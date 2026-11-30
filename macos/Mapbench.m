#import <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>

@interface App : NSObject <NSApplicationDelegate, WKScriptMessageHandler, WKUIDelegate, WKNavigationDelegate>
@property NSWindow *window;
@property WKWebView *web;
@property NSWindow *settingsWindow;
@property (copy) NSString *theme;
@end

@implementation App
static NSString *const ThemeDefaultsKey = @"MapbenchTheme";

- (void)applyTheme:(NSString *)theme {
    self.theme = theme;
    BOOL light = [theme isEqualToString:@"light"];
    NSString *appearance = light ? NSAppearanceNameAqua : NSAppearanceNameDarkAqua;
    NSAppearance *selected = [NSAppearance appearanceNamed:appearance];
    self.window.appearance = selected;
    self.settingsWindow.appearance = selected;
    NSColor *background = light ? [NSColor colorWithSRGBRed:217.0/255 green:231.0/255 blue:243.0/255 alpha:1]
        : [NSColor colorWithSRGBRed:20.0/255 green:39.0/255 blue:61.0/255 alpha:1];
    self.window.backgroundColor = background;
    self.web.underPageBackgroundColor = background;
}

- (void)changeAppearance:(NSSegmentedControl *)sender {
    if (sender.selectedSegment < 0) return;
    NSString *theme = sender.selectedSegment == 0 ? @"light" : @"dark";
    [NSUserDefaults.standardUserDefaults setObject:theme forKey:ThemeDefaultsKey];
    [self applyTheme:theme];
    [self send:@[@"theme",theme]];
}

- (void)showSettings:(id)sender {
    if (!self.settingsWindow) {
        NSWindow *settings = [[NSWindow alloc] initWithContentRect:NSMakeRect(0,0,340,100)
            styleMask:NSWindowStyleMaskTitled|NSWindowStyleMaskClosable
            backing:NSBackingStoreBuffered defer:NO];
        settings.title = @"Mapbench Settings";
        settings.releasedWhenClosed = NO;
        settings.appearance = self.window.appearance;

        NSTextField *label = [NSTextField labelWithString:@"Appearance"];
        label.frame = NSMakeRect(22,40,115,20);
        NSSegmentedControl *appearance = [NSSegmentedControl segmentedControlWithLabels:@[@"Light",@"Dark"]
            trackingMode:NSSegmentSwitchTrackingSelectOne target:self action:@selector(changeAppearance:)];
        appearance.frame = NSMakeRect(143,37,174,26);
        appearance.selectedSegment = [self.theme isEqualToString:@"dark"] ? 1 : 0;
        appearance.accessibilityLabel = @"Appearance";
        [settings.contentView addSubview:label];
        [settings.contentView addSubview:appearance];
        [settings center];
        self.settingsWindow = settings;
    }
    [self.settingsWindow makeKeyAndOrderFront:sender];
}

- (void)openProject:(id)sender { [self send:@[@"chooseProject",@""]]; }
- (void)saveProject:(id)sender { [self send:@[@"createProject",@""]]; }
- (void)exportPatch:(id)sender { [self send:@[@"createPatch",@""]]; }
- (void)applyPatch:(id)sender { [self send:@[@"choosePatch",@""]]; }
- (void)recognizeTables:(id)sender { [self send:@[@"recognizeTables",@""]]; }
- (void)compareBinary:(id)sender { [self send:@[@"chooseComparison",@""]]; }

- (void)applicationDidFinishLaunching:(NSNotification *)note {
    NSMenu *menu = [NSMenu new];
    NSMenuItem *root = [NSMenuItem new];
    [menu addItem:root];
    root.submenu = [[NSMenu alloc] initWithTitle:@"Mapbench"];
    NSMenuItem *settings = [root.submenu addItemWithTitle:@"Settings…" action:@selector(showSettings:) keyEquivalent:@","];
    settings.target = self;
    [root.submenu addItem:NSMenuItem.separatorItem];
    [root.submenu addItemWithTitle:@"Quit Mapbench" action:@selector(terminate:) keyEquivalent:@"q"];
    NSMenuItem *file = [[NSMenuItem alloc] initWithTitle:@"File" action:nil keyEquivalent:@""];
    file.submenu = [[NSMenu alloc] initWithTitle:@"File"];
    [file.submenu addItemWithTitle:@"Export Patch…" action:@selector(exportPatch:) keyEquivalent:@""].target = self;
    [file.submenu addItemWithTitle:@"Apply Patch…" action:@selector(applyPatch:) keyEquivalent:@""].target = self;
    [menu addItem:file];
    NSMenuItem *projects = [[NSMenuItem alloc] initWithTitle:@"Projects" action:NULL keyEquivalent:@""];
    projects.submenu = [[NSMenu alloc] initWithTitle:@"Projects"];
    [projects.submenu addItemWithTitle:@"Open Project…" action:@selector(openProject:) keyEquivalent:@"o"].target = self;
    [projects.submenu addItemWithTitle:@"Save Project…" action:@selector(saveProject:) keyEquivalent:@"s"].target = self;
    [projects.submenu addItem:NSMenuItem.separatorItem];
    [projects.submenu addItemWithTitle:@"Recognize Tables" action:@selector(recognizeTables:) keyEquivalent:@""].target = self;
    [projects.submenu addItemWithTitle:@"Compare Binary…" action:@selector(compareBinary:) keyEquivalent:@""].target = self;
    [menu addItem:projects];
    NSApp.mainMenu = menu;

    self.window = [[NSWindow alloc] initWithContentRect:NSMakeRect(0,0,1220,780)
        styleMask:NSWindowStyleMaskTitled|NSWindowStyleMaskClosable|NSWindowStyleMaskResizable|NSWindowStyleMaskMiniaturizable
        backing:NSBackingStoreBuffered defer:NO];
    self.window.title = @"Mapbench";
    self.window.restorable = NO;
    self.window.minSize = NSMakeSize(725,440);
    NSScreen *screen = NSScreen.mainScreen;
    if (screen) [self.window setFrame:screen.visibleFrame display:NO];
    else [self.window center];
    WKWebViewConfiguration *config = [WKWebViewConfiguration new];
    [config.userContentController addScriptMessageHandler:self name:@"desktop"];
    NSString *savedTheme = [NSUserDefaults.standardUserDefaults stringForKey:ThemeDefaultsKey];
    if (![savedTheme isEqualToString:@"light"] && ![savedTheme isEqualToString:@"dark"]) {
        NSString *systemAppearance = [NSApp.effectiveAppearance bestMatchFromAppearancesWithNames:
            @[NSAppearanceNameAqua, NSAppearanceNameDarkAqua]];
        savedTheme = [systemAppearance isEqualToString:NSAppearanceNameDarkAqua] ? @"dark" : @"light";
    }
    [self applyTheme:savedTheme];
    NSString *themeScript = [NSString stringWithFormat:@"window.mapbenchTheme = '%@';", savedTheme];
    [config.userContentController addUserScript:[[WKUserScript alloc] initWithSource:themeScript
        injectionTime:WKUserScriptInjectionTimeAtDocumentStart forMainFrameOnly:YES]];
    self.web = [[WKWebView alloc] initWithFrame:self.window.contentView.bounds configuration:config];
    self.web.UIDelegate = self;
    self.web.navigationDelegate = self;
    self.web.underPageBackgroundColor = self.window.backgroundColor;
    self.window.contentView = self.web;
    [self.window makeKeyAndOrderFront:nil];
    [NSApp activateIgnoringOtherApps:YES];
    NSURL *page = [NSBundle.mainBundle URLForResource:@"index" withExtension:@"html"];
    [self.web loadFileURL:page allowingReadAccessToURL:[page URLByDeletingLastPathComponent]];
}
- (BOOL)applicationShouldTerminateAfterLastWindowClosed:(NSApplication *)app { return YES; }

- (void)send:(NSArray *)parts {
    [self.web callAsyncJavaScript:@"receive(...parts)" arguments:@{@"parts":parts}
        inFrame:nil inContentWorld:WKContentWorld.pageWorld completionHandler:nil];
}
- (void)fail:(NSString *)message { [self send:@[@"error",message ?: @"The operation failed."]]; }
- (void)webView:(WKWebView *)web didFinishNavigation:(WKNavigation *)navigation {
    [self send:@[@"theme",self.theme]];
}
- (BOOL)convertMapFile:(NSURL *)input to:(NSURL *)output format:(NSString *)format
    error:(NSError **)error diagnostic:(NSString **)diagnostic {
    NSURL *log = [[output URLByDeletingLastPathComponent] URLByAppendingPathComponent:@"converter.log"];
    [NSFileManager.defaultManager createFileAtPath:log.path contents:nil attributes:nil];
    NSFileHandle *logHandle = [NSFileHandle fileHandleForWritingAtPath:log.path];
    NSTask *task = [NSTask new];
    task.executableURL = [NSBundle.mainBundle URLForResource:@"xdfkit" withExtension:nil];
    task.arguments = @[@"-f",format,input.path,output.path];
    task.standardError = logHandle;
    BOOL success = NO;
    if ([task launchAndReturnError:error]) {
        [task waitUntilExit];
        success = task.terminationStatus == 0;
        *diagnostic = [NSString stringWithContentsOfURL:log encoding:NSUTF8StringEncoding error:nil];
    }
    [logHandle closeFile];
    return success;
}
- (void)importPack:(NSURL *)url {
    [self send:@[@"status",@"Reading map pack…"]];
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED,0), ^{
        NSFileManager *files = NSFileManager.defaultManager;
        NSURL *folder = [files.temporaryDirectory URLByAppendingPathComponent:NSUUID.UUID.UUIDString];
        NSError *error = nil;
        NSString *failure = nil;
        NSDictionary *pack = nil;
        if ([files createDirectoryAtURL:folder withIntermediateDirectories:NO attributes:nil error:&error]) {
            NSURL *output = [folder URLByAppendingPathComponent:@"maps.json"];
            if ([self convertMapFile:url to:output format:@"json" error:&error diagnostic:&failure]) {
                    NSData *result = [NSData dataWithContentsOfURL:output options:0 error:&error];
                    if (result) {
                        id parsed = [NSJSONSerialization JSONObjectWithData:result options:0 error:&error];
                        if ([parsed isKindOfClass:NSDictionary.class] && [parsed[@"objects"] isKindOfClass:NSArray.class]) {
                            NSMutableDictionary *definitions = [@{
                                @"objects":parsed[@"objects"],
                                @"categories":[parsed[@"categories"] isKindOfClass:NSArray.class] ? parsed[@"categories"] : @[]
                            } mutableCopy];
                            if (parsed[@"binaryBase"]) definitions[@"binaryBase"] = parsed[@"binaryBase"];
                            if (parsed[@"project"]) definitions[@"project"] = parsed[@"project"];
                            if (![url.pathExtension.lowercaseString isEqualToString:@"kp"] && failure.length) {
                                definitions[@"importDiagnostic"] = failure;
                            }
                            pack = definitions;
                        }
                    }
            }
            [files removeItemAtURL:folder error:nil];
        }
        dispatch_async(dispatch_get_main_queue(), ^{
            if (pack) [self send:@[@"pack",url.lastPathComponent,pack]];
            else [self fail:failure.length ? failure : (error.localizedDescription ?: @"Unsupported or unreadable KP map pack.")];
        });
    });
}
- (void)savePackData:(NSData *)data to:(NSURL *)destination {
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED,0), ^{
        NSFileManager *files = NSFileManager.defaultManager;
        NSURL *folder = [files.temporaryDirectory URLByAppendingPathComponent:NSUUID.UUID.UUIDString];
        NSError *error = nil;
        NSString *diagnostic = nil;
        BOOL saved = NO;
        if ([files createDirectoryAtURL:folder withIntermediateDirectories:NO attributes:nil error:&error]) {
            NSURL *input = [folder URLByAppendingPathComponent:@"maps.json"];
            NSURL *output = [folder URLByAppendingPathComponent:@"maps.kp"];
            if ([data writeToURL:input options:NSDataWritingAtomic error:&error] &&
                [self convertMapFile:input to:output format:@"kp" error:&error diagnostic:&diagnostic]) {
                NSData *pack = [NSData dataWithContentsOfURL:output options:0 error:&error];
                if (pack.length) saved = [pack writeToURL:destination options:NSDataWritingAtomic error:&error];
            }
            [files removeItemAtURL:folder error:nil];
        }
        dispatch_async(dispatch_get_main_queue(), ^{
            if (saved) [self send:@[@"mapsSaved",destination.lastPathComponent]];
            else [self fail:diagnostic.length ? diagnostic : (error.localizedDescription ?: @"Could not save the KP map pack.")];
        });
    });
}
- (void)webView:(WKWebView *)web runJavaScriptAlertPanelWithMessage:(NSString *)message
    initiatedByFrame:(WKFrameInfo *)frame completionHandler:(void (^)(void))completion {
    NSAlert *alert = [NSAlert new];
    alert.messageText = @"Mapbench";
    alert.informativeText = message;
    [alert beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse response) {
        completion();
    }];
}
- (void)webView:(WKWebView *)web runJavaScriptConfirmPanelWithMessage:(NSString *)message
    initiatedByFrame:(WKFrameInfo *)frame completionHandler:(void (^)(BOOL))completion {
    NSAlert *alert = [NSAlert new];
    alert.messageText = message;
    [alert addButtonWithTitle:@"Cancel"];
    [alert addButtonWithTitle:@"Continue"];
    [alert beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse response) {
        completion(response == NSAlertSecondButtonReturn);
    }];
}

- (void)readSelectedFile:(NSURL *)url pack:(BOOL)isPack comparison:(BOOL)isComparison patch:(BOOL)isPatch project:(BOOL)isProject {
    NSString *extension = url.pathExtension.lowercaseString;
    if (isPack && ![extension isEqualToString:@"json"] && ![extension isEqualToString:@"xml"]) {
        [self importPack:url];
        return;
    }
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED,0), ^{
        NSError *error = nil;
        NSData *data = [NSData dataWithContentsOfURL:url options:0 error:&error];
        NSArray *reply;
        if (!data.length) {
            reply = @[@"error",error.localizedDescription ?: @"The selected file is empty."];
        } else if (isPack && [extension isEqualToString:@"xml"]) {
            NSString *xml = [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
            if (!xml) xml = [[NSString alloc] initWithData:data encoding:NSUTF16StringEncoding];
            reply = xml ? @[@"romraider",url.lastPathComponent,xml] : @[@"error",@"This XML is neither UTF-8 nor UTF-16."];
        } else if (isPack) {
            id document = [NSJSONSerialization JSONObjectWithData:data options:0 error:&error];
            if ([document isKindOfClass:NSDictionary.class] &&
                [document[@"format"] isEqual:@"mapbench-map-list-1"] &&
                [document[@"objects"] isKindOfClass:NSArray.class] &&
                [document[@"categories"] isKindOfClass:NSArray.class]) {
                reply = @[@"pack",url.lastPathComponent,document];
            } else reply = @[@"error",@"Choose a KP, XDF, RomRaider XML, or a Mapbench JSON definition."];
        } else {
            NSString *kind = isProject ? @"project" : (isPatch ? @"patch" : (isComparison ? @"comparison" : @"binary"));
            reply = @[kind,url.lastPathComponent,[data base64EncodedStringWithOptions:0]];
        }
        dispatch_async(dispatch_get_main_queue(), ^{[self send:reply];});
    });
}

- (void)userContentController:(WKUserContentController *)controller didReceiveScriptMessage:(WKScriptMessage *)message {
    if (![message.body isKindOfClass:NSDictionary.class] || !message.frameInfo.isMainFrame) return;
    NSDictionary *request = message.body;
    NSString *command = request[@"command"];
    if ([command isEqual:@"openBIN"] || [command isEqual:@"openKP"] ||
        [command isEqual:@"openComparison"] || [command isEqual:@"openPatch"] || [command isEqual:@"openProject"]) {
        BOOL isPack = [command isEqual:@"openKP"];
        BOOL isComparison = [command isEqual:@"openComparison"];
        BOOL isPatch = [command isEqual:@"openPatch"];
        BOOL isProject = [command isEqual:@"openProject"];
        NSOpenPanel *panel = [NSOpenPanel openPanel];
        panel.canChooseFiles = YES;
        panel.canChooseDirectories = NO;
        panel.allowsMultipleSelection = NO;
        panel.allowedFileTypes = isProject ? @[@"mbproject"] : isPack ? @[@"kp",@"json",@"xml",@"xdf",@"a2l",@"dam",@"damos"] : (isPatch ? @[@"mbpatch"] : nil);
        panel.title = isProject ? @"Open Mapbench Project" : isPack ? @"Import Map Definitions" :
            (isPatch ? @"Apply Mapbench Patch" : (isComparison ? @"Open Comparison Binary" : @"Open ECU Binary"));
        [panel beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse response) {
            if (response != NSModalResponseOK) return;
            [self readSelectedFile:panel.URL pack:isPack comparison:isComparison patch:isPatch project:isProject];
        }];
    } else if ([command isEqual:@"export"] || [command isEqual:@"saveMaps"] || [command isEqual:@"savePatch"] || [command isEqual:@"saveProject"]) {
        BOOL isMapList = [command isEqual:@"saveMaps"];
        BOOL isPatch = [command isEqual:@"savePatch"];
        BOOL isProject = [command isEqual:@"saveProject"];
        NSString *payload = request[@"data"];
        if (![payload isKindOfClass:NSString.class]) return;
        NSData *data = isMapList ? [payload dataUsingEncoding:NSUTF8StringEncoding]
            : [[NSData alloc] initWithBase64EncodedString:payload options:0];
        if (!data.length) { [self fail:@"There is nothing to save."]; return; }
        NSSavePanel *panel = [NSSavePanel savePanel];
        if (isMapList) panel.allowedFileTypes = @[@"kp"];
        if (isProject) panel.allowedFileTypes = @[@"mbproject"];
        if (isPatch) panel.allowedFileTypes = @[@"mbpatch"];
        panel.nameFieldStringValue = request[@"name"];
        [panel beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse response) {
            if (response != NSModalResponseOK) return;
            if (isMapList) { [self savePackData:data to:panel.URL]; return; }
            if (isProject) {
                NSURL *destination = panel.URL;
                dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED,0), ^{
                    NSError *error = nil;
                    BOOL saved = [data writeToURL:destination options:NSDataWritingAtomic error:&error];
                    dispatch_async(dispatch_get_main_queue(), ^{
                        if (saved) [self send:@[@"projectSaved",destination.lastPathComponent,request[@"projectToken"] ?: @0]];
                        else [self fail:error.localizedDescription];
                    });
                });
                return;
            }
            NSError *error = nil;
            if ([data writeToURL:panel.URL options:NSDataWritingAtomic error:&error]) {
                [self send:@[@"status",[NSString stringWithFormat:@"Exported %@",panel.URL.lastPathComponent]]];
            } else [self fail:error.localizedDescription];
        }];
    }
}
@end

int main(int argc, char **argv) {
    @autoreleasepool {
        App *delegate = [App new];
        NSApplication *application = NSApplication.sharedApplication;
        [application setActivationPolicy:NSApplicationActivationPolicyRegular];
        application.delegate = delegate;
        [application run];
    }
    return 0;
}
