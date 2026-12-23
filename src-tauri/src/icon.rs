//! The icon Finder shows for an app.

use objc2::{AnyThread, rc::autoreleasepool};
use objc2_app_kit::{NSBitmapImageFileType, NSBitmapImageRep, NSWorkspace};
use objc2_foundation::{NSDataBase64EncodingOptions, NSDictionary, NSPoint, NSRect, NSSize, NSString};

/// Enough for a sharp 28 point icon on a Retina screen.
const SIDE: f64 = 64.0;

/// A PNG as a `data:` address, the only outside image source the page allows.
pub fn data_url(path: &str) -> Option<String> {
    autoreleasepool(|_| {
        let image = NSWorkspace::sharedWorkspace().iconForFile(&NSString::from_str(path));
        let mut area = NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(SIDE, SIDE));
        // SAFETY: `area` outlives the call, and there are no hints of a wrong type.
        let pixels = unsafe { image.CGImageForProposedRect_context_hints(&mut area, None, None) }?;
        let bitmap = NSBitmapImageRep::initWithCGImage(NSBitmapImageRep::alloc(), &pixels);
        // SAFETY: an empty dictionary holds no property of a wrong type.
        let png = unsafe { bitmap.representationUsingType_properties(NSBitmapImageFileType::PNG, &NSDictionary::new()) }?;
        Some(format!("data:image/png;base64,{}", png.base64EncodedStringWithOptions(NSDataBase64EncodingOptions::empty())))
    })
}
