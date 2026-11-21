// Baca sensor suhu Apple Silicon via IOHIDEventSystem (tanpa sudo). Output: JSON {nama: derajatC}
#import <Foundation/Foundation.h>
#include <IOKit/hidsystem/IOHIDEventSystemClient.h>
typedef struct __IOHIDEvent *IOHIDEventRef;
typedef struct __IOHIDServiceClient *IOHIDServiceClientRef;
IOHIDEventSystemClientRef IOHIDEventSystemClientCreate(CFAllocatorRef);
int IOHIDEventSystemClientSetMatching(IOHIDEventSystemClientRef, CFDictionaryRef);
IOHIDEventRef IOHIDServiceClientCopyEvent(IOHIDServiceClientRef, int64_t, int32_t, int64_t);
CFStringRef IOHIDServiceClientCopyProperty(IOHIDServiceClientRef, CFStringRef);
double IOHIDEventGetFloatValue(IOHIDEventRef, int32_t);
int main(void){ @autoreleasepool {
  IOHIDEventSystemClientRef sys = IOHIDEventSystemClientCreate(kCFAllocatorDefault);
  NSDictionary *m = @{@"PrimaryUsagePage":@0xff00, @"PrimaryUsage":@5};
  IOHIDEventSystemClientSetMatching(sys, (__bridge CFDictionaryRef)m);
  NSArray *svcs = (__bridge_transfer NSArray*)IOHIDEventSystemClientCopyServices(sys);
  NSMutableDictionary *out = [NSMutableDictionary dictionary];
  for (id s in svcs) {
    IOHIDServiceClientRef sc = (__bridge IOHIDServiceClientRef)s;
    NSString *name = (__bridge_transfer NSString*)IOHIDServiceClientCopyProperty(sc, CFSTR("Product"));
    IOHIDEventRef ev = IOHIDServiceClientCopyEvent(sc, 15, 0, 0);
    if (!name || !ev) { if (ev) CFRelease(ev); continue; }
    double t = IOHIDEventGetFloatValue(ev, 15 << 16); CFRelease(ev);
    if (t > 0 && t < 150) out[name] = @(round(t*10)/10);
  }
  printf("%s\n", [[[NSString alloc] initWithData:[NSJSONSerialization dataWithJSONObject:out options:0 error:nil] encoding:NSUTF8StringEncoding] UTF8String]);
}}
