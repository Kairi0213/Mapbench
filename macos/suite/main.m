#import <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>

@interface SuiteDelegate : NSObject <NSApplicationDelegate, WKScriptMessageHandlerWithReply>
@property (nonatomic, strong) NSWindow *window;
@property (nonatomic, strong) NSURL *page;
@end

static NSURL *LibrarySupport(NSError **error) {
    return [NSFileManager.defaultManager URLForDirectory:NSApplicationSupportDirectory inDomain:NSUserDomainMask
                                      appropriateForURL:nil create:YES error:error];
}

static NSURL *LibraryPreference(NSURL *support) {
    return [support URLByAppendingPathComponent:@"ECU File Library Location.json"];
}

static NSDictionary *LibraryLocation(NSURL *support, NSString *folder) {
    NSString *standard = [support URLByAppendingPathComponent:@"ECU File Library" isDirectory:YES].path;
    return @{@"folder":folder ?: standard, @"defaultFolder":standard};
}

static NSString *ValidateLibraryFolder(NSURL *folder) {
    NSFileManager *files = NSFileManager.defaultManager;
    NSError *error = nil;
    NSArray *items = [files contentsOfDirectoryAtPath:folder.path error:&error];
    if (!items) return error.localizedDescription;
    if (![files isWritableFileAtPath:folder.path]) return @"Choose a writable folder.";
    if ([items containsObject:@".portable-library-v1"]) {
        return @"Choose a native macOS library folder. Portable libraries can be transferred with a family archive.";
    }
    if ([items containsObject:@"Library.json"]) {
        NSData *data = [NSData dataWithContentsOfURL:[folder URLByAppendingPathComponent:@"Library.json"] options:0 error:&error];
        id index = data ? [NSJSONSerialization JSONObjectWithData:data options:0 error:&error] : nil;
        if (![index isKindOfClass:NSDictionary.class] || ![index[@"version"] isEqual:@1] ||
            ![index[@"files"] isKindOfClass:NSArray.class]) return @"The folder contains an invalid ECU File Library index.";
    } else {
        for (NSString *item in items) {
            if (![item isEqualToString:@".DS_Store"] && ![item isEqualToString:@"Files"]) {
                return @"Choose an existing ECU File Library folder or an empty folder.";
            }
        }
        if ([items containsObject:@"Files"]) {
            NSArray *objects = [files contentsOfDirectoryAtPath:[folder URLByAppendingPathComponent:@"Files"].path error:&error];
            if (!objects || objects.count) return @"Choose an existing ECU File Library folder or an empty folder.";
        }
    }
    return nil;
}

@implementation SuiteDelegate

- (void)applicationDidFinishLaunching:(NSNotification *)notification {
    self.page = [NSBundle.mainBundle URLForResource:@"index" withExtension:@"html" subdirectory:@"suite"];
    if (!self.page) {
        NSAlert *alert = [[NSAlert alloc] init];
        alert.messageText = @"MBSuite resources are missing";
        alert.informativeText = @"Extract the entire MBSuite ZIP and open the included app.";
        [alert runModal];
        [NSApp terminate:nil];
        return;
    }

    NSRect frame = NSMakeRect(0, 0, 800, 500);
    self.window = [[NSWindow alloc] initWithContentRect:frame
                                            styleMask:NSWindowStyleMaskTitled | NSWindowStyleMaskClosable |
                                                      NSWindowStyleMaskMiniaturizable | NSWindowStyleMaskResizable
                                              backing:NSBackingStoreBuffered defer:NO];
    self.window.title = @"MBSuite";
    self.window.contentMinSize = NSMakeSize(450, 415);

    WKWebViewConfiguration *config = [[WKWebViewConfiguration alloc] init];
    [config.userContentController addScriptMessageHandlerWithReply:self contentWorld:WKContentWorld.pageWorld name:@"suite"];
    WKWebView *view = [[WKWebView alloc] initWithFrame:frame configuration:config];
    self.window.contentView = view;
    [view loadFileURL:self.page allowingReadAccessToURL:self.page.URLByDeletingLastPathComponent];

    [self.window center];
    [self.window makeKeyAndOrderFront:nil];
    [NSApp activateIgnoringOtherApps:YES];
}

- (void)userContentController:(WKUserContentController *)controller
     didReceiveScriptMessage:(WKScriptMessage *)message
                replyHandler:(void (^)(id, NSString *))reply {
    NSURL *url = message.frameInfo.request.URL;
    if (!message.frameInfo.isMainFrame || !url.isFileURL || ![url.path isEqualToString:self.page.path] ||
        ![message.body isKindOfClass:NSDictionary.class]) {
        reply(nil, @"Unknown MBSuite request.");
        return;
    }

    NSDictionary *request = message.body;
    id command = request[@"command"];
    NSUserDefaults *preferences = NSUserDefaults.standardUserDefaults;
    NSArray *themes = @[@"track", @"dyno", @"workshop"];
    if ([command isEqual:@"getTheme"]) {
        NSString *saved = [preferences stringForKey:@"SuiteTheme"];
        reply(saved && [themes containsObject:saved] ? saved : @"track", nil);
        return;
    }
    if ([command isEqual:@"setTheme"] && request[@"theme"] && [themes containsObject:request[@"theme"]]) {
        [preferences setObject:request[@"theme"] forKey:@"SuiteTheme"];
        reply(NSNull.null, nil);
        return;
    }
    if ([command isEqual:@"getLibraryFolder"] || [command isEqual:@"chooseLibraryFolder"] ||
        [command isEqual:@"resetLibraryFolder"]) {
        [self librarySettings:command reply:reply];
        return;
    }
    if ([command isEqual:@"open"]) {
        id app = request[@"app"];
        if ([app isEqual:@"mapbench"]) {
            [self openApp:@"Mapbench.app" identifier:@"local.mapbench.editor" reply:reply];
            return;
        }
        if ([app isEqual:@"library"]) {
            [self openApp:@"ECUFileLibrary.app" identifier:@"local.mapbench.ecu-library" reply:reply];
            return;
        }
    }
    reply(nil, @"Unknown MBSuite application or preference.");
}

- (void)librarySettings:(NSString *)command reply:(void (^)(id, NSString *))reply {
    NSError *error = nil;
    NSURL *support = LibrarySupport(&error);
    if (!support) {
        reply(nil, error.localizedDescription);
        return;
    }
    NSURL *preference = LibraryPreference(support);
    if ([command isEqualToString:@"getLibraryFolder"]) {
        NSData *data = [NSData dataWithContentsOfURL:preference options:0 error:&error];
        if (!data && [error.domain isEqualToString:NSCocoaErrorDomain] && error.code == NSFileReadNoSuchFileError) {
            reply(LibraryLocation(support, nil), nil);
            return;
        }
        id record = data ? [NSJSONSerialization JSONObjectWithData:data options:0 error:&error] : nil;
        id path = [record isKindOfClass:NSDictionary.class] ? record[@"folder"] : nil;
        if (![path isKindOfClass:NSString.class] || ![path isAbsolutePath]) {
            reply(nil, error.localizedDescription ?: @"Invalid ECU File Library folder preference.");
            return;
        }
        reply(LibraryLocation(support, path), nil);
        return;
    }
    if ([command isEqualToString:@"resetLibraryFolder"]) {
        if (![NSFileManager.defaultManager removeItemAtURL:preference error:&error] &&
            !([error.domain isEqualToString:NSCocoaErrorDomain] &&
              (error.code == NSFileNoSuchFileError || error.code == NSFileReadNoSuchFileError))) {
            reply(nil, error.localizedDescription);
            return;
        }
        reply(LibraryLocation(support, nil), nil);
        return;
    }
    NSOpenPanel *panel = [NSOpenPanel openPanel];
    panel.title = @"Choose ECU File Library Folder";
    panel.prompt = @"Choose Folder";
    panel.canChooseDirectories = YES;
    panel.canChooseFiles = NO;
    panel.canCreateDirectories = YES;
    [panel beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse result) {
        if (result != NSModalResponseOK || !panel.URL) {
            reply(NSNull.null, nil);
            return;
        }
        NSURL *folder = panel.URL.URLByResolvingSymlinksInPath;
        NSString *failure = ValidateLibraryFolder(folder);
        if (failure) {
            reply(nil, failure);
            return;
        }
        NSError *saveError = nil;
        NSData *json = [NSJSONSerialization dataWithJSONObject:@{@"folder":folder.path} options:0 error:&saveError];
        if (!json || ![json writeToURL:preference options:NSDataWritingAtomic error:&saveError]) {
            reply(nil, saveError.localizedDescription);
            return;
        }
        reply(LibraryLocation(support, folder.path), nil);
    }];
}

- (void)openApp:(NSString *)bundleName identifier:(NSString *)identifier reply:(void (^)(id, NSString *))reply {
    NSURL *directory = NSBundle.mainBundle.bundleURL.URLByDeletingLastPathComponent;
    NSURL *sibling = [directory URLByAppendingPathComponent:bundleName isDirectory:YES];
    NSURL *embedded = [NSBundle.mainBundle.bundleURL URLByAppendingPathComponent:@"Contents/Helpers" isDirectory:YES];
    embedded = [embedded URLByAppendingPathComponent:bundleName isDirectory:YES];
    NSURL *application = nil;
    for (NSURL *candidate in @[embedded, sibling]) {
        if ([[[NSBundle bundleWithURL:candidate] bundleIdentifier] isEqualToString:identifier]) {
            application = candidate;
            break;
        }
    }
    if (!application) application = [NSWorkspace.sharedWorkspace URLForApplicationWithBundleIdentifier:identifier];
    if (!application) {
        reply(nil, [NSString stringWithFormat:@"Keep %@ beside MBSuite.app or install it in Applications.", bundleName]);
        return;
    }
    NSWorkspaceOpenConfiguration *configuration = [NSWorkspaceOpenConfiguration configuration];
    [NSWorkspace.sharedWorkspace openApplicationAtURL:application configuration:configuration
        completionHandler:^(NSRunningApplication *app, NSError *error) {
            dispatch_async(dispatch_get_main_queue(), ^{ reply(error ? nil : NSNull.null, error.localizedDescription); });
        }];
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
