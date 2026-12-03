#import <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>

@interface App : NSObject <NSApplicationDelegate, WKScriptMessageHandler, WKUIDelegate, WKNavigationDelegate>
@property NSWindow *window;
@property WKWebView *web;
@property NSWindow *settingsWindow;
@property (copy) NSString *theme;
@property NSURL *pendingLibraryRequest;
@property BOOL readyForLibrary;
@property NSUInteger libraryRequestToken;
@end

static NSArray<NSString *> *Themes(void) {
    return @[@"light", @"dark", @"terminal", @"midnight", @"drafting"];
}

@implementation App
static NSString *const ThemeDefaultsKey = @"MapbenchTheme";

- (void)applyTheme:(NSString *)theme {
    self.theme = theme;
    BOOL light = [theme isEqualToString:@"light"] || [theme isEqualToString:@"drafting"];
    NSString *appearance = light ? NSAppearanceNameAqua : NSAppearanceNameDarkAqua;
    NSAppearance *selected = [NSAppearance appearanceNamed:appearance];
    self.window.appearance = selected;
    self.settingsWindow.appearance = selected;
    NSNumber *rgb = @{@"light":@0xd9e7f3, @"dark":@0x14273d, @"terminal":@0x0e1511,
        @"midnight":@0x171525, @"drafting":@0xe8e2d4}[theme];
    NSUInteger color = rgb.unsignedIntegerValue;
    NSColor *background = [NSColor colorWithSRGBRed:((color >> 16) & 255)/255.0
        green:((color >> 8) & 255)/255.0 blue:(color & 255)/255.0 alpha:1];
    self.window.backgroundColor = background;
    self.web.underPageBackgroundColor = background;
}

- (void)changeAppearance:(NSPopUpButton *)sender {
    NSInteger index = sender.indexOfSelectedItem;
    if (index < 0 || (NSUInteger)index >= Themes().count) return;
    NSString *theme = Themes()[index];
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
        NSPopUpButton *appearance = [[NSPopUpButton alloc] initWithFrame:NSMakeRect(143,37,174,26) pullsDown:NO];
        [appearance addItemsWithTitles:@[@"Vista Light", @"Vista Dark", @"Terminal", @"Midnight", @"Drafting Paper"]];
        [appearance selectItemAtIndex:[Themes() indexOfObject:self.theme]];
        appearance.target = self;
        appearance.action = @selector(changeAppearance:);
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
- (void)showLibraryTools:(id)sender { [self send:@[@"showLibraryTools",@""]]; }
- (void)sendRevisionToLibrary:(id)sender { [self send:@[@"saveLibraryRevision",@""]]; }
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
    [file.submenu addItemWithTitle:@"Library Tools…" action:@selector(showLibraryTools:) keyEquivalent:@""].target = self;
    [file.submenu addItemWithTitle:@"Save as Library Revision…" action:@selector(sendRevisionToLibrary:) keyEquivalent:@""].target = self;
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
    if (!savedTheme || ![Themes() containsObject:savedTheme]) {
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
    self.readyForLibrary = YES;
    NSURL *pending = self.pendingLibraryRequest;
    self.pendingLibraryRequest = nil;
    if (pending) [self openLibraryRequest:pending];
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
- (NSDictionary *)convertedPack:(NSURL *)url failure:(NSString **)message {
    NSFileManager *files = NSFileManager.defaultManager;
    NSURL *folder = [files.temporaryDirectory URLByAppendingPathComponent:NSUUID.UUID.UUIDString];
    NSError *error = nil;
    NSString *diagnostic = nil;
    NSDictionary *pack = nil;
    if ([files createDirectoryAtURL:folder withIntermediateDirectories:NO attributes:nil error:&error]) {
        NSURL *output = [folder URLByAppendingPathComponent:@"maps.json"];
        if ([self convertMapFile:url to:output format:@"json" error:&error diagnostic:&diagnostic]) {
            NSData *data = [NSData dataWithContentsOfURL:output options:0 error:&error];
            id parsed = data ? [NSJSONSerialization JSONObjectWithData:data options:0 error:&error] : nil;
            if ([parsed isKindOfClass:NSDictionary.class] && [parsed[@"objects"] isKindOfClass:NSArray.class]) {
                NSMutableDictionary *definitions = [@{
                    @"objects":parsed[@"objects"],
                    @"categories":[parsed[@"categories"] isKindOfClass:NSArray.class] ? parsed[@"categories"] : @[]
                } mutableCopy];
                if (parsed[@"binaryBase"]) definitions[@"binaryBase"] = parsed[@"binaryBase"];
                if (parsed[@"project"]) definitions[@"project"] = parsed[@"project"];
                if (![url.pathExtension.lowercaseString isEqualToString:@"kp"] && diagnostic.length) {
                    definitions[@"importDiagnostic"] = diagnostic;
                }
                pack = definitions;
            }
        }
        [files removeItemAtURL:folder error:NULL];
    }
    if (!pack) *message = diagnostic.length ? diagnostic : (error.localizedDescription ?: @"Unsupported or unreadable map pack.");
    return pack;
}

- (NSArray *)readPack:(NSURL *)url named:(NSString *)name {
    NSString *extension = url.pathExtension.lowercaseString;
    if (![extension isEqualToString:@"xml"] && ![extension isEqualToString:@"json"]) {
        NSString *failure = nil;
        NSDictionary *pack = [self convertedPack:url failure:&failure];
        return pack ? @[@"pack",name,pack] : @[@"error",failure];
    }
    NSError *error = nil;
    NSData *data = [NSData dataWithContentsOfURL:url options:0 error:&error];
    if (!data.length) return @[@"error",error.localizedDescription ?: @"The map pack is empty."];
    if ([extension isEqualToString:@"xml"]) {
        NSString *xml = [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
        if (!xml) xml = [[NSString alloc] initWithData:data encoding:NSUTF16StringEncoding];
        return xml ? @[@"romraider",name,xml] : @[@"error",@"This XML is neither UTF-8 nor UTF-16."];
    }
    id document = [NSJSONSerialization JSONObjectWithData:data options:0 error:&error];
    if ([document isKindOfClass:NSDictionary.class] &&
        [document[@"format"] isEqual:@"mapbench-map-list-1"] &&
        [document[@"objects"] isKindOfClass:NSArray.class] &&
        [document[@"categories"] isKindOfClass:NSArray.class]) return @[@"pack",name,document];
    return @[@"error",@"Choose a valid Mapbench JSON definition."];
}

- (NSArray *)readLibraryRequest:(NSURL *)url {
    NSNumber *size = nil;
    [url getResourceValue:&size forKey:NSURLFileSizeKey error:NULL];
    if (!size || size.unsignedLongLongValue > 65536) return @[@"error",@"Invalid ECU File Library request."];
    NSError *error = nil;
    NSData *data = [NSData dataWithContentsOfURL:url options:0 error:&error];
    id request = data ? [NSJSONSerialization JSONObjectWithData:data options:0 error:&error] : nil;
    if (![request isKindOfClass:NSDictionary.class] || ![request[@"format"] isEqual:@"mapbench-ecu-library-1"]) {
        return @[@"error", @"Invalid ECU File Library request."];
    }
    NSString *binaryPath = request[@"binaryPath"], *binaryName = request[@"binaryName"];
    NSString *packPath = request[@"packPath"], *packName = request[@"packName"];
    if (![binaryPath isKindOfClass:NSString.class] || !binaryPath.isAbsolutePath ||
        ![binaryName isKindOfClass:NSString.class] || !binaryName.length ||
        (packPath && (![packPath isKindOfClass:NSString.class] || !packPath.isAbsolutePath ||
                      ![packName isKindOfClass:NSString.class] || !packName.length))) {
        return @[@"error",@"The library request contains invalid file paths."];
    }
    NSURL *binary = [NSURL fileURLWithPath:binaryPath];
    NSNumber *binarySize = nil, *regular = nil;
    [binary getResourceValue:&binarySize forKey:NSURLFileSizeKey error:NULL];
    [binary getResourceValue:&regular forKey:NSURLIsRegularFileKey error:NULL];
    if (!regular.boolValue || !binarySize.unsignedLongLongValue || binarySize.unsignedLongLongValue>64*1024*1024) {
        return @[@"error",@"The library binary is missing, empty, or larger than 64 MiB."];
    }
    NSData *rom = [NSData dataWithContentsOfURL:binary options:NSDataReadingMappedIfSafe error:&error];
    if (!rom.length) return @[@"error",error.localizedDescription ?: @"Could not open the library binary."];
    NSArray *pack = @[];
    if (packPath) {
        NSURL *mapPack = [NSURL fileURLWithPath:packPath];
        NSSet *supported = [NSSet setWithArray:@[@"kp",@"xml",@"json",@"xdf",@"a2l",@"dam",@"damos"]];
        if (![supported containsObject:mapPack.pathExtension.lowercaseString]) return @[@"error",@"Unsupported library map pack."];
        pack = [self readPack:mapPack named:packName];
        if ([pack.firstObject isEqual:@"error"]) return pack;
    }
    NSMutableDictionary *workspace = [@{@"binary":[rom base64EncodedStringWithOptions:0],@"pack":pack} mutableCopy];
    NSString *family = request[@"familyID"], *returnApp = request[@"returnApp"];
    if ([family isKindOfClass:NSString.class] && [[NSUUID alloc] initWithUUIDString:family] &&
        [returnApp isKindOfClass:NSString.class] && returnApp.isAbsolutePath) {
        NSMutableDictionary *link = [@{@"familyID":family, @"returnApp":returnApp} mutableCopy];
        for (NSString *key in @[@"fileID",@"review",@"stockPath",@"stockSize",@"software",@"sourcePath",@"sourceName",@"libraryRoot"]) {
            if ([request[key] isKindOfClass:NSString.class]) link[key] = request[key];
        }
        workspace[@"link"] = link;
        if ([request[@"logName"] isKindOfClass:NSString.class]) {
            NSURL *sidecar = [url.URLByDeletingPathExtension URLByAppendingPathExtension:@"log.json"];
            NSNumber *size = nil;
            [sidecar getResourceValue:&size forKey:NSURLFileSizeKey error:NULL];
            NSData *data = size.unsignedLongLongValue > 0 && size.unsignedLongLongValue <= 8*1024*1024 ?
                [NSData dataWithContentsOfURL:sidecar options:0 error:NULL] : nil;
            id rows = data ? [NSJSONSerialization JSONObjectWithData:data options:0 error:NULL] : nil;
            if ([rows isKindOfClass:NSArray.class] && [rows count] > 1)
                workspace[@"log"] = @{@"name":request[@"logName"],@"rows":rows};
        }
    }
    return @[@"libraryWorkspace",binaryName,workspace];
}

- (void)openLibraryRequest:(NSURL *)url {
    NSUInteger token = ++self.libraryRequestToken;
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED,0), ^{
        NSArray *reply = [self readLibraryRequest:url];
        dispatch_async(dispatch_get_main_queue(), ^{
            if (self.libraryRequestToken == token) [self send:reply];
        });
    });
}

- (void)application:(NSApplication *)application openURLs:(NSArray<NSURL *> *)urls {
    for (NSURL *url in urls.reverseObjectEnumerator) {
        if (!url.isFileURL || ![url.pathExtension.lowercaseString isEqual:@"mblibrary"]) continue;
        if (self.readyForLibrary) [self openLibraryRequest:url];
        else self.pendingLibraryRequest = url;
        break;
    }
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
    if (isPack) [self send:@[@"status",@"Reading map pack…"]];
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED,0), ^{
        NSArray *reply;
        if (isPack) {
            reply = [self readPack:url named:url.lastPathComponent];
        } else {
            NSError *error = nil;
            NSData *data = [NSData dataWithContentsOfURL:url options:0 error:&error];
            NSString *kind = isProject ? @"project" : (isPatch ? @"patch" : (isComparison ? @"comparison" : @"binary"));
            reply = data.length ? @[kind,url.lastPathComponent,[data base64EncodedStringWithOptions:0]]
                : @[@"error",error.localizedDescription ?: @"The selected file is empty."];
        }
        dispatch_async(dispatch_get_main_queue(), ^{[self send:reply];});
    });
}

- (void)sendLibraryRevision:(NSDictionary *)request {
    NSString *name = request[@"name"], *notes = request[@"notes"], *family = request[@"familyID"];
    NSString *appPath = request[@"returnApp"], *payload = request[@"data"];
    NSString *sourceID = request[@"fileID"], *report = request[@"report"];
    if (![name isKindOfClass:NSString.class] || !name.length || name.length>120 ||
        ![notes isKindOfClass:NSString.class] || notes.length>4000 ||
        ![family isKindOfClass:NSString.class] || ![[NSUUID alloc] initWithUUIDString:family] ||
        ![appPath isKindOfClass:NSString.class] || !appPath.isAbsolutePath ||
        ![payload isKindOfClass:NSString.class] || payload.length>90*1024*1024) {
        [self fail:@"Invalid library revision request."];
        return;
    }
    NSURL *app = [NSURL fileURLWithPath:appPath isDirectory:YES];
    NSBundle *bundle = [NSBundle bundleWithURL:app];
    if (![bundle.bundleIdentifier isEqualToString:@"local.mapbench.ecu-library"] ||
        ![[bundle objectForInfoDictionaryKey:@"ECULibraryRevisionHandoff"] isEqual:@1]) {
        [self fail:@"Reopen the binary from the updated ECU File Library before saving a revision."];
        return;
    }
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED,0), ^{
        NSData *bytes = [[NSData alloc] initWithBase64EncodedString:payload options:0];
        NSFileManager *files = NSFileManager.defaultManager;
        NSURL *folder = [files.temporaryDirectory URLByAppendingPathComponent:@"ECULibraryReturns" isDirectory:YES];
        NSURL *base = [folder URLByAppendingPathComponent:NSUUID.UUID.UUIDString];
        NSURL *binary = [base URLByAppendingPathExtension:@"bin"];
        NSURL *manifest = [base URLByAppendingPathExtension:@"mbrevision"];
        NSURL *reportURL = [base URLByAppendingPathExtension:@"txt"];
        NSData *reportData = [report isKindOfClass:NSString.class] ? [report dataUsingEncoding:NSUTF8StringEncoding] : nil;
        if (reportData.length > 256*1024) reportData = nil;
        NSError *error = nil;
        NSMutableDictionary *details = [@{
            @"format":@"mapbench-library-revision-1", @"name":name, @"notes":notes, @"familyID":family,
            @"sourceID":([sourceID isKindOfClass:NSString.class] && [[NSUUID alloc] initWithUUIDString:sourceID] ? sourceID : @"")
        } mutableCopy];
        NSString *libraryRoot = request[@"libraryRoot"];
        if ([libraryRoot isKindOfClass:NSString.class] && libraryRoot.isAbsolutePath) details[@"libraryRoot"] = libraryRoot;
        NSData *document = [NSJSONSerialization dataWithJSONObject:details options:0 error:&error];
        BOOL saved = bytes.length && bytes.length<=64*1024*1024 && document &&
            [files createDirectoryAtURL:folder withIntermediateDirectories:YES attributes:@{NSFilePosixPermissions:@0700} error:&error] &&
            [bytes writeToURL:binary options:NSDataWritingAtomic error:&error] &&
            (!reportData || [reportData writeToURL:reportURL options:NSDataWritingAtomic error:&error]) &&
            [document writeToURL:manifest options:NSDataWritingAtomic error:&error];
        if (!saved) {
            [files removeItemAtURL:binary error:NULL];
            [files removeItemAtURL:manifest error:NULL];
            [files removeItemAtURL:reportURL error:NULL];
        }
        dispatch_async(dispatch_get_main_queue(), ^{
            if (!saved) {
                [self fail:error.localizedDescription ?: @"Could not prepare the library revision."];
                return;
            }
            [[NSWorkspace sharedWorkspace] openURLs:@[manifest] withApplicationAtURL:app
                configuration:[NSWorkspaceOpenConfiguration configuration]
                completionHandler:^(NSRunningApplication *application, NSError *failure) {
                    if (failure) {
                        [files removeItemAtURL:binary error:NULL];
                        [files removeItemAtURL:manifest error:NULL];
            [files removeItemAtURL:reportURL error:NULL];
                    }
                    dispatch_async(dispatch_get_main_queue(), ^{
                        if (failure) [self fail:failure.localizedDescription];
                        else [self send:@[@"status",@"Sent revision to ECU File Library"]];
                    });
                }];
        });
    });
}

- (void)loadLibraryComparison:(NSDictionary *)request {
    NSString *path = request[@"data"], *name = request[@"name"];
    if (![path isKindOfClass:NSString.class] || !path.isAbsolutePath || ![name isKindOfClass:NSString.class]) return;
    NSURL *url = [NSURL fileURLWithPath:path];
    NSNumber *size = nil;
    [url getResourceValue:&size forKey:NSURLFileSizeKey error:NULL];
    if (!size.unsignedLongLongValue || size.unsignedLongLongValue > 64*1024*1024) {
        [self fail:@"The library comparison binary is missing or too large."];
        return;
    }
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED,0), ^{
        NSData *bytes = [NSData dataWithContentsOfURL:url];
        dispatch_async(dispatch_get_main_queue(), ^{
            if (bytes.length) [self send:@[@"libraryComparison",name,@{
                @"data":[bytes base64EncodedStringWithOptions:0],@"fileID":request[@"fileID"] ?: @""
            }]];
            else [self fail:@"Could not read the library comparison binary."];
        });
    });
}

- (void)userContentController:(WKUserContentController *)controller didReceiveScriptMessage:(WKScriptMessage *)message {
    if (![message.body isKindOfClass:NSDictionary.class] || !message.frameInfo.isMainFrame) return;
    NSDictionary *request = message.body;
    NSString *command = request[@"command"];
    if ([command isEqual:@"loadLibraryComparison"]) { [self loadLibraryComparison:request]; return; }
    if ([command isEqual:@"sendLibraryRevision"]) { [self sendLibraryRevision:request]; return; }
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
    } else if ([command isEqual:@"export"] || [command isEqual:@"saveLibraryReport"] || [command isEqual:@"saveMaps"] || [command isEqual:@"savePatch"] || [command isEqual:@"saveProject"]) {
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
