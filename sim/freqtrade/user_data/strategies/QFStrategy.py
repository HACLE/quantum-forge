"""Quantum Forge v1.5.0 on freqtrade (DRY-RUN / paper only).
Same math as worker.js / sim/lib/qfsim.js on 1H candles:
  side   SHORT when EMA25 < EMA99, else LONG (one side per coin)
  E1     LONG: lowBB*.45 + EMA99*.35 + low24*.20 clamped into an ATR pullback band below price
         SHORT: upBB*.45 + EMA99*.35 + high24*.20 clamped above price
  ladder E2/E3 1.75% apart, 1/3 of the stake each (position adjustment)
  SL     avg -/+ 9%     TP1 midBB, TP2 opposite band, TP3 extension: 1/3, 1/3, rest
  TTL    unfilled E1 cancelled after 24h, any position closed after 72h
Risk desk: stake sized so a stop costs <= 1% of the wallet; MaxDrawdown protection halts at -10% for 72h.
"""
from datetime import datetime, timedelta
import numpy as np
import pandas as pd
from freqtrade.strategy import IStrategy, stoploss_from_absolute
from freqtrade.persistence import Trade, Order

GAP, SLP, RISK = 0.0175, 0.09, 0.01


def clamp(lo, hi, v):
    return max(lo, min(hi, v))


class QFStrategy(IStrategy):
    INTERFACE_VERSION = 3
    timeframe = "1h"
    can_short = True
    stoploss = -0.30                     # real stop comes from custom_stoploss (avg -/+ 9%)
    use_custom_stoploss = True
    minimal_roi = {"0": 100}             # exits are handled by the QF targets below
    position_adjustment_enable = True
    max_entry_position_adjustment = 2
    process_only_new_candles = True
    startup_candle_count = 200
    use_exit_signal = True               # needed for custom_exit (TP3 + 72h); populate_exit_trend sets no signals
    order_types = {"entry": "limit", "exit": "limit", "stoploss": "market", "stoploss_on_exchange": False}

    @property
    def protections(self):
        return [{"method": "MaxDrawdown", "lookback_period_candles": 24 * 30, "trade_limit": 4,
                 "stop_duration_candles": 72, "max_allowed_drawdown": 0.10}]

    def populate_indicators(self, df: pd.DataFrame, metadata: dict) -> pd.DataFrame:
        c = df["close"]
        df["ema25"] = c.ewm(span=25, adjust=False).mean()
        df["ema99"] = c.ewm(span=99, adjust=False).mean()
        df["mid"] = c.rolling(20).mean()
        sd = c.rolling(20).std(ddof=0)
        df["lowbb"], df["upbb"] = df["mid"] - 2 * sd, df["mid"] + 2 * sd
        df["low24"], df["high24"] = df["low"].rolling(24).min(), df["high"].rolling(24).max()
        df["low48"], df["high48"] = df["low"].rolling(48).min(), df["high"].rolling(48).max()
        tr = pd.concat([df["high"] - df["low"], (df["high"] - c.shift()).abs(), (df["low"] - c.shift()).abs()], axis=1).max(axis=1)
        df["atr"] = tr.rolling(14).mean()
        return df

    @staticmethod
    def levels(r):
        p, atrp = r["close"], (r["atr"] / r["close"]) if r["atr"] > 0 else 0.02
        mn = clamp(0.012, 0.040, 0.006 + atrp * 1.25); mx = clamp(mn + 0.015, 0.085, 0.020 + atrp * 2.80)
        ext = clamp(0.045, 0.140, atrp * 2.40)
        if r["ema25"] < r["ema99"]:
            s1 = r["upbb"] * .45 + r["ema99"] * .35 + r["high24"] * .20
            s1 = max(clamp(p * (1 + mn), p * (1 + mx), s1), p * 1.001)
            es = [s1, s1 * (1 + GAP), s1 * (1 + GAP) ** 2]; avg = sum(es) / 3
            t1 = min(r["mid"], s1 * 0.994); t2 = min(r["lowbb"], t1 * 0.998)
            t3 = min(r["low24"], r["low48"], t2, t2 * (1 - ext))
            return {"side": "short", "e": es, "avg": avg, "sl": avg * (1 + SLP), "tp": [t1, t2, t3]}
        e1 = r["lowbb"] * .45 + r["ema99"] * .35 + r["low24"] * .20
        e1 = min(clamp(p * (1 - mx), p * (1 - mn), e1), p * 0.999)
        es = [e1, e1 * (1 - GAP), e1 * (1 - GAP) ** 2]; avg = sum(es) / 3
        t1 = max(r["mid"], avg * 1.001); t2 = max(r["upbb"], t1 * 1.002)
        t3 = max(r["high24"], r["high48"], t2, t2 * (1 + ext))
        return {"side": "long", "e": es, "avg": avg, "sl": avg * (1 - SLP), "tp": [t1, t2, t3]}

    def populate_entry_trend(self, df: pd.DataFrame, metadata: dict) -> pd.DataFrame:
        ok = df["ema99"].notna() & df["upbb"].notna() & df["atr"].notna() & (df["volume"] > 0)
        df.loc[ok & (df["ema25"] >= df["ema99"]), ["enter_long", "enter_tag"]] = (1, "qf150_long")
        df.loc[ok & (df["ema25"] < df["ema99"]), ["enter_short", "enter_tag"]] = (1, "qf150_short")
        return df

    def populate_exit_trend(self, df: pd.DataFrame, metadata: dict) -> pd.DataFrame:
        return df

    def _last_levels(self, pair):
        df, _ = self.dp.get_analyzed_dataframe(pair, self.timeframe)
        if df is None or df.empty: return None
        return self.levels(df.iloc[-1])

    def custom_entry_price(self, pair, trade, current_time, proposed_rate, entry_tag, side, **kw):
        if trade is not None:                                   # ladder legs E2/E3
            lv = trade.get_custom_data("lv")
            n = trade.nr_of_successful_entries
            return lv["e"][min(n, 2)] if lv else proposed_rate
        lv = self._last_levels(pair)
        if not lv or lv["side"] != side: return None
        self._pending = getattr(self, "_pending", {}); self._pending[pair] = lv
        return lv["e"][0]

    def custom_stake_amount(self, pair, current_time, current_rate, proposed_stake, min_stake, max_stake, leverage, entry_tag, side, **kw):
        lv = getattr(self, "_pending", {}).get(pair) or self._last_levels(pair)
        wallet = self.wallets.get_total_stake_amount()
        if not lv: return 0
        total = wallet * RISK / SLP                             # stop at -9% from avg costs 1% of the wallet
        return max(min_stake or 0, min(max_stake, total / 3))  # first leg = 1/3

    def order_filled(self, pair: str, trade: Trade, order: Order, current_time: datetime, **kw):
        if order.ft_order_side == trade.entry_side and trade.get_custom_data("lv") is None:
            lv = getattr(self, "_pending", {}).pop(pair, None) or self._last_levels(pair)
            if lv:
                trade.set_custom_data("lv", lv); trade.set_custom_data("tp_hit", 0)
                trade.set_custom_data("leg_stake", trade.stake_amount)

    def adjust_trade_position(self, trade: Trade, current_time, current_rate, current_profit, min_stake, max_stake, **kw):
        lv = trade.get_custom_data("lv")
        if not lv: return None
        short = trade.is_short
        tp_hit = trade.get_custom_data("tp_hit") or 0
        # ladder entries while no target has been hit
        if tp_hit == 0 and trade.nr_of_successful_entries < 3 and not trade.has_open_orders:
            nxt = lv["e"][trade.nr_of_successful_entries]
            if (current_rate >= nxt) if short else (current_rate <= nxt):
                return trade.get_custom_data("leg_stake") or trade.stake_amount, "qf_ladder"
        # TP1 / TP2: take 1/3 each (TP3 = full exit in custom_exit)
        if tp_hit < 2 and not trade.has_open_orders:
            t = lv["tp"][tp_hit]
            if (current_rate <= t) if short else (current_rate >= t):
                trade.set_custom_data("tp_hit", tp_hit + 1)
                return -(trade.stake_amount / (3 - tp_hit)), f"qf_tp{tp_hit + 1}"
        return None

    def custom_exit(self, pair, trade: Trade, current_time, current_rate, current_profit, **kw):
        lv = trade.get_custom_data("lv")
        if lv:
            t3 = lv["tp"][2]
            if (current_rate <= t3) if trade.is_short else (current_rate >= t3): return "qf_tp3"
        if current_time - trade.open_date_utc > timedelta(hours=72): return "qf_time72h"
        return None

    def custom_stoploss(self, pair, trade: Trade, current_time, current_rate, current_profit, after_fill, **kw):
        lv = trade.get_custom_data("lv")
        if not lv: return None
        sl = trade.open_rate * (1 + SLP) if trade.is_short else trade.open_rate * (1 - SLP)   # open_rate = avg of filled legs
        return stoploss_from_absolute(sl, current_rate, is_short=trade.is_short, leverage=trade.leverage)

    def leverage(self, pair, current_time, current_rate, proposed_leverage, max_leverage, entry_tag, side, **kw):
        return 1.0
