#import <Cocoa/Cocoa.h>

@interface SuiteDelegate : NSObject <NSApplicationDelegate>
@property (nonatomic, strong) NSWindow *window;
@end

@implementation SuiteDelegate

- (void)applicationDidFinishLaunching:(NSNotification *)notification {
    NSRect frame = NSMakeRect(0, 0, 540, 334);
    self.window = [[NSWindow alloc] initWithContentRect:frame
                                            styleMask:NSWindowStyleMaskTitled | NSWindowStyleMaskClosable | NSWindowStyleMaskMiniaturizable
                                              backing:NSBackingStoreBuffered defer:NO];
    self.window.title = @"MBSuite";

    NSTextField *heading = [NSTextField labelWithString:@"MBSuite"];
    heading.font = [NSFont systemFontOfSize:32 weight:NSFontWeightSemibold];
    NSStackView *stack = [NSStackView stackViewWithViews:@[
        heading,
        [self appRow:@"Mapbench" detail:@"Open and edit calibration maps." action:@selector(openMapbench:)],
        [self appRow:@"ECU File Library" detail:@"Browse stock files, revisions, and logs." action:@selector(openLibrary:)]
    ]];
    stack.orientation = NSUserInterfaceLayoutOrientationVertical;
    stack.alignment = NSLayoutAttributeLeading;
    stack.spacing = 20;
    stack.translatesAutoresizingMaskIntoConstraints = NO;
    [self.window.contentView addSubview:stack];
    [NSLayoutConstraint activateConstraints:@[
        [stack.leadingAnchor constraintEqualToAnchor:self.window.contentView.leadingAnchor constant:34],
        [stack.trailingAnchor constraintEqualToAnchor:self.window.contentView.trailingAnchor constant:-34],
        [stack.centerYAnchor constraintEqualToAnchor:self.window.contentView.centerYAnchor]
    ]];

    [self.window center];
    [self.window makeKeyAndOrderFront:nil];
    [NSApp activateIgnoringOtherApps:YES];
}

- (NSView *)appRow:(NSString *)name detail:(NSString *)detail action:(SEL)action {
    NSButton *button = [NSButton buttonWithTitle:name target:self action:action];
    button.bezelStyle = NSBezelStyleRounded;
    button.controlSize = NSControlSizeLarge;
    NSTextField *caption = [NSTextField labelWithString:detail];
    caption.textColor = NSColor.secondaryLabelColor;
    NSStackView *row = [NSStackView stackViewWithViews:@[button, caption]];
    row.orientation = NSUserInterfaceLayoutOrientationVertical;
    row.alignment = NSLayoutAttributeLeading;
    row.spacing = 5;
    return row;
}

- (void)openMapbench:(id)sender {
    [self openApp:@"Mapbench.app" identifier:@"local.mapbench.editor"];
}

- (void)openLibrary:(id)sender {
    [self openApp:@"ECUFileLibrary.app" identifier:@"local.mapbench.ecu-library"];
}

- (void)openApp:(NSString *)bundleName identifier:(NSString *)identifier {
    NSURL *directory = NSBundle.mainBundle.bundleURL.URLByDeletingLastPathComponent;
    NSURL *sibling = [directory URLByAppendingPathComponent:bundleName isDirectory:YES];
    NSURL *application = [[[NSBundle bundleWithURL:sibling] bundleIdentifier] isEqualToString:identifier] ?
        sibling : [NSWorkspace.sharedWorkspace URLForApplicationWithBundleIdentifier:identifier];
    if (!application) {
        [self showError:[NSString stringWithFormat:@"Keep %@ beside MBSuite.app or install it in Applications.", bundleName]];
        return;
    }
    NSWorkspaceOpenConfiguration *configuration = [NSWorkspaceOpenConfiguration configuration];
    [NSWorkspace.sharedWorkspace openApplicationAtURL:application configuration:configuration
        completionHandler:^(NSRunningApplication *app, NSError *error) {
            if (error) dispatch_async(dispatch_get_main_queue(), ^{ [self showError:error.localizedDescription]; });
        }];
}

- (void)showError:(NSString *)message {
    NSAlert *alert = [[NSAlert alloc] init];
    alert.messageText = @"Could not open the application";
    alert.informativeText = message;
    [alert beginSheetModalForWindow:self.window completionHandler:nil];
}

- (BOOL)applicationShouldTerminateAfterLastWindowClosed:(NSApplication *)sender {
    return YES;
}

@end

int main(void) {
    @autoreleasepool {
        NSApplication *app = NSApplication.sharedApplication;
        [app setActivationPolicy:NSApplicationActivationPolicyRegular];
        SuiteDelegate *delegate = [[SuiteDelegate alloc] init];
        app.delegate = delegate;

        NSMenu *mainMenu = [[NSMenu alloc] init];
        NSMenuItem *appItem = [[NSMenuItem alloc] init];
        [mainMenu addItem:appItem];
        NSMenu *appMenu = [[NSMenu alloc] initWithTitle:@"MBSuite"];
        [appMenu addItemWithTitle:@"Quit MBSuite" action:@selector(terminate:) keyEquivalent:@"q"];
        appItem.submenu = appMenu;
        app.mainMenu = mainMenu;
        [app run];
    }
    return 0;
}
