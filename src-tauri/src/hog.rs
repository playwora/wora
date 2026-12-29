// @hiaaryan: macOS "hog mode": while one is held, no other app can play to the device. rodio
// and cpal never ask for it. Elsewhere a hold is only ever recognised, never taken.

#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
pub(crate) struct Hog(u32);

// @hiaaryan: Off macOS there is nothing to ask for. A raw ALSA device, `hw:`, is one
// program's by nature and counts as held; a sound server or a shared stream never does.
#[cfg(not(target_os = "macos"))]
impl Hog {
    pub(crate) fn take(device: &rodio::Device) -> Option<Self> {
        let id = rodio::DeviceTrait::id(device).ok()?;
        id.id().starts_with("hw:").then_some(Self(0))
    }
}

#[cfg(target_os = "macos")]
mod coreaudio {
    use super::Hog;
    use objc2_core_audio::{
        kAudioDevicePropertyHogMode, kAudioHardwarePropertyTranslateUIDToDevice,
        kAudioObjectPropertyElementMain, kAudioObjectPropertyScopeGlobal, kAudioObjectSystemObject,
        AudioObjectGetPropertyData, AudioObjectPropertyAddress, AudioObjectSetPropertyData,
    };
    use objc2_core_foundation::CFString;
    use rodio::{Device, DeviceTrait};
    use std::ptr::{null, NonNull};

    const fn address(selector: u32) -> AudioObjectPropertyAddress {
        AudioObjectPropertyAddress {
            mSelector: selector,
            mScope: kAudioObjectPropertyScopeGlobal,
            mElement: kAudioObjectPropertyElementMain,
        }
    }

    // @hiaaryan: The owner is a process id; -1 is nobody. Asking only flips ours on or off and
    // never takes it from another app, so `true` is the owner coming back as the one asked for.
    fn own(device: u32, owner: i32) -> bool {
        let mut now = owner;
        // @hiaaryan: SAFETY: the property is one `pid_t`, the size passed, and the system
        // writes the owner it ends up with back into the same value.
        let status = unsafe {
            AudioObjectSetPropertyData(
                device,
                NonNull::from(&address(kAudioDevicePropertyHogMode)),
                0,
                null(),
                size_of::<i32>() as u32,
                NonNull::from(&mut now).cast(),
            )
        };

        status == 0 && now == owner
    }

    impl Hog {
        pub(crate) fn take(device: &Device) -> Option<Self> {
            // @hiaaryan: cpal keeps the device's number to itself and hands out its UID, so the
            // system is asked to turn one back into the other.
            let uid = CFString::from_str(device.id().ok()?.id());
            let uid: *const CFString = &*uid;
            let mut id = 0u32;
            let mut size = size_of::<u32>() as u32;

            // @hiaaryan: SAFETY: the qualifier is one `CFStringRef` and the answer one
            // `AudioObjectID`, each passed with its own size; `uid` outlives the call.
            let status = unsafe {
                AudioObjectGetPropertyData(
                    kAudioObjectSystemObject as u32,
                    NonNull::from(&address(kAudioHardwarePropertyTranslateUIDToDevice)),
                    size_of::<*const CFString>() as u32,
                    (&raw const uid).cast(),
                    NonNull::from(&mut size),
                    NonNull::from(&mut id).cast(),
                )
            };

            (status == 0 && id != 0 && own(id, std::process::id() as i32)).then_some(Self(id))
        }
    }

    impl Drop for Hog {
        fn drop(&mut self) {
            own(self.0, -1);
        }
    }
}
