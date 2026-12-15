#import <CoreAudio/CoreAudio.h>
#import <CoreAudio/AudioHardwareTapping.h>
#import <CoreAudio/CATapDescription.h>
#import <AVFoundation/AVFoundation.h>
#import <unistd.h>

typedef struct {
    AudioObjectID tap, device;
    AudioDeviceIOProcID io;
    void *sink;
    double rate;
} FinchTap;
extern void finch_samples(void *, const float *, unsigned, unsigned, double);

static OSStatus receive(AudioObjectID id, const AudioTimeStamp *now, const AudioBufferList *data,
    const AudioTimeStamp *inTime, AudioBufferList *out, const AudioTimeStamp *outTime, void *ctx) {
    FinchTap *t = ctx;
    if (data && data->mNumberBuffers) {
        AudioBuffer b = data->mBuffers[0];
        if (b.mData && b.mNumberChannels)
            finch_samples(t->sink,b.mData,b.mDataByteSize/sizeof(float),b.mNumberChannels,t->rate);
    }
    return noErr;
}
void finch_stop(FinchTap *t) {
    if (!t) return;
    if (t->io) {
        AudioDeviceStop(t->device,t->io);
        AudioDeviceDestroyIOProcID(t->device,t->io);
    }
    if (t->device) AudioHardwareDestroyAggregateDevice(t->device);
    if (t->tap) AudioHardwareDestroyProcessTap(t->tap);
    free(t);
}
int finch_mic_permission(void) {
    @autoreleasepool {
        if ([AVCaptureDevice authorizationStatusForMediaType:AVMediaTypeAudio]==AVAuthorizationStatusNotDetermined) {
            dispatch_semaphore_t wait = dispatch_semaphore_create(0);
            [AVCaptureDevice requestAccessForMediaType:AVMediaTypeAudio completionHandler:^(BOOL granted){dispatch_semaphore_signal(wait);}];
            dispatch_semaphore_wait(wait, DISPATCH_TIME_FOREVER);
        }
        return [AVCaptureDevice authorizationStatusForMediaType:AVMediaTypeAudio]==AVAuthorizationStatusAuthorized;
    }
}
FinchTap *finch_start(void *sink) {
    @autoreleasepool {
        FinchTap *t=calloc(1,sizeof(FinchTap));
        t->sink=sink;
        AudioObjectPropertyAddress addr={kAudioHardwarePropertyTranslatePIDToProcessObject,kAudioObjectPropertyScopeGlobal,kAudioObjectPropertyElementMain};
        pid_t pid=getpid();
        AudioObjectID process=0;
        UInt32 size=sizeof(process);
        AudioObjectGetPropertyData(kAudioObjectSystemObject,&addr,sizeof(pid),&pid,&size,&process);
        CATapDescription *desc = [[CATapDescription alloc] initMonoGlobalTapButExcludeProcesses:process ? @[@(process)] : @[]];
        desc.private=YES;
        if (AudioHardwareCreateProcessTap(desc,&t->tap)!=noErr) {finch_stop(t);return NULL;}
        addr.mSelector=kAudioTapPropertyFormat;
        AudioStreamBasicDescription fmt={0};
        size=sizeof(fmt);
        if (AudioObjectGetPropertyData(t->tap,&addr,0,NULL,&size,&fmt)!=noErr || !(fmt.mFormatFlags & kAudioFormatFlagIsFloat) || fmt.mBitsPerChannel!=32) {finch_stop(t);return NULL;}
        t->rate=fmt.mSampleRate;
        NSDictionary *config=@{
            @kAudioAggregateDeviceNameKey:@"Finch System Audio",
            @kAudioAggregateDeviceUIDKey:NSUUID.UUID.UUIDString,
            @kAudioAggregateDeviceIsPrivateKey:@YES,
            @kAudioAggregateDeviceTapAutoStartKey:@YES,
            @kAudioAggregateDeviceTapListKey:@[@{@kAudioSubTapUIDKey:desc.UUID.UUIDString,@kAudioSubTapDriftCompensationKey:@YES}]
        };
        if (AudioHardwareCreateAggregateDevice((__bridge CFDictionaryRef)config,&t->device)!=noErr ||
            AudioDeviceCreateIOProcID(t->device,receive,t,&t->io)!=noErr ||
            AudioDeviceStart(t->device,t->io)!=noErr) {finch_stop(t);return NULL;}
        return t;
    }
}
