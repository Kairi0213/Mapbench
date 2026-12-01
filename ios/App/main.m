#import <UIKit/UIKit.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>
#import <WebKit/WebKit.h>
#import <stdlib.h>

extern char *MBConvertMaps(void *data, int length, char *filename, char *format, char *output);

static NSString *const ThemeDefaultsKey = @"MapbenchTheme";
static BOOL IsTheme(id theme) {
    return [@[@"light", @"dark", @"terminal", @"midnight", @"drafting"] containsObject:theme ?: NSNull.null];
}
static const NSUInteger transferLimit = 160 * 1024 * 1024;
static NSString *const pickerExport = @"documentExport";

@interface Workspace : UIViewController <WKScriptMessageHandler, WKUIDelegate, WKNavigationDelegate, UIDocumentPickerDelegate>
@property WKWebView *web;
@property NSURL *page;
@property NSMapTable<UIDocumentPickerViewController *, NSDictionary *> *requests;
@end

@implementation Workspace
- (void)viewDidLoad {
    [super viewDidLoad];
    self.requests = [NSMapTable strongToStrongObjectsMapTable];
    self.view.backgroundColor = UIColor.systemBackgroundColor;
    WKWebViewConfiguration *config = [WKWebViewConfiguration new];
    config.websiteDataStore = WKWebsiteDataStore.nonPersistentDataStore;
    [config.userContentController addScriptMessageHandler:self name:@"desktop"];
    NSString *theme = [NSUserDefaults.standardUserDefaults stringForKey:ThemeDefaultsKey];
    if (!IsTheme(theme)) theme = self.traitCollection.userInterfaceStyle == UIUserInterfaceStyleDark ? @"dark" : @"light";
    NSString *source = [NSString stringWithFormat:@"window.mapbenchTheme='%@';", theme];
    [config.userContentController addUserScript:[[WKUserScript alloc] initWithSource:source
        injectionTime:WKUserScriptInjectionTimeAtDocumentStart forMainFrameOnly:YES]];
    self.web = [[WKWebView alloc] initWithFrame:CGRectZero configuration:config];
    self.web.UIDelegate = self;
    self.web.navigationDelegate = self;
    self.web.scrollView.bounces = NO;
    self.web.scrollView.contentInsetAdjustmentBehavior = UIScrollViewContentInsetAdjustmentNever;
    self.web.translatesAutoresizingMaskIntoConstraints = NO;
    [self.view addSubview:self.web];
    UILayoutGuide *safe = self.view.safeAreaLayoutGuide;
    [NSLayoutConstraint activateConstraints:@[
        [self.web.topAnchor constraintEqualToAnchor:safe.topAnchor],
        [self.web.bottomAnchor constraintEqualToAnchor:safe.bottomAnchor],
        [self.web.leadingAnchor constraintEqualToAnchor:safe.leadingAnchor],
        [self.web.trailingAnchor constraintEqualToAnchor:safe.trailingAnchor]
    ]];
    self.page = [NSBundle.mainBundle URLForResource:@"index" withExtension:@"html"];
    if (self.page) [self.web loadFileURL:self.page allowingReadAccessToURL:self.page.URLByDeletingLastPathComponent];
}

- (void)webView:(WKWebView *)web decidePolicyForNavigationAction:(WKNavigationAction *)action
    decisionHandler:(void (^)(WKNavigationActionPolicy))decision {
    decision([action.request.URL isEqual:self.page] ? WKNavigationActionPolicyAllow : WKNavigationActionPolicyCancel);
}

- (void)send:(NSArray *)parts {
    [self.web callAsyncJavaScript:@"await receive(...parts)" arguments:@{@"parts":parts}
        inFrame:nil inContentWorld:WKContentWorld.pageWorld completionHandler:nil];
}

- (void)fail:(NSString *)message {
    [self send:@[@"error", message ?: @"The operation failed."]];
}

- (void)webView:(WKWebView *)web runJavaScriptAlertPanelWithMessage:(NSString *)message
    initiatedByFrame:(WKFrameInfo *)frame completionHandler:(void (^)(void))completion {
    UIAlertController *alert = [UIAlertController alertControllerWithTitle:@"Mapbench" message:message
        preferredStyle:UIAlertControllerStyleAlert];
    [alert addAction:[UIAlertAction actionWithTitle:@"OK" style:UIAlertActionStyleDefault handler:^(UIAlertAction *action) { completion(); }]];
    [self presentViewController:alert animated:YES completion:nil];
}

- (void)webView:(WKWebView *)web runJavaScriptConfirmPanelWithMessage:(NSString *)message
    initiatedByFrame:(WKFrameInfo *)frame completionHandler:(void (^)(BOOL))completion {
    UIAlertController *alert = [UIAlertController alertControllerWithTitle:@"Mapbench" message:message
        preferredStyle:UIAlertControllerStyleAlert];
    [alert addAction:[UIAlertAction actionWithTitle:@"Cancel" style:UIAlertActionStyleCancel handler:^(UIAlertAction *action) { completion(NO); }]];
    [alert addAction:[UIAlertAction actionWithTitle:@"Continue" style:UIAlertActionStyleDefault handler:^(UIAlertAction *action) { completion(YES); }]];
    [self presentViewController:alert animated:YES completion:nil];
}

- (void)showPicker:(UIDocumentPickerViewController *)picker request:(NSDictionary *)request {
    if (self.presentedViewController) return;
    [self.requests setObject:request forKey:picker];
    picker.delegate = self;
    [self presentViewController:picker animated:YES completion:nil];
}

- (void)readFile:(NSURL *)url command:(NSString *)command {
    [self send:@[@"status", @"Reading file…"]];
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
        BOOL scoped = [url startAccessingSecurityScopedResource];
        NSFileCoordinator *coordinator = [[NSFileCoordinator alloc] initWithFilePresenter:nil];
        NSError *coordinationError = nil;
        __block NSArray *reply = nil;
        [coordinator coordinateReadingItemAtURL:url options:0 error:&coordinationError byAccessor:^(NSURL *accessible) {
            NSError *error = nil;
            NSNumber *size = nil;
            [accessible getResourceValue:&size forKey:NSURLFileSizeKey error:NULL];
            if (size.unsignedLongLongValue > transferLimit) {
                reply = @[@"error", @"The selected file is too large."];
                return;
            }
            NSData *data = [NSData dataWithContentsOfURL:accessible options:NSDataReadingMappedIfSafe error:&error];
            if (!data.length || data.length>transferLimit) {
                reply = @[@"error", error.localizedDescription ?: @"The selected file is empty or too large."];
                return;
            }
            NSString *name = url.lastPathComponent;
            if ([command isEqualToString:@"openKP"]) {
                NSString *ext = name.pathExtension.lowercaseString;
                if ([ext isEqualToString:@"xml"]) {
                    NSString *xml = [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
                    if (!xml) xml = [[NSString alloc] initWithData:data encoding:NSUTF16StringEncoding];
                    reply = xml ? @[@"romraider",name,xml] : @[@"error",@"The XML text encoding could not be read."];
                    return;
                }
                if (![ext isEqualToString:@"json"]) {
                    NSURL *output = [NSFileManager.defaultManager.temporaryDirectory URLByAppendingPathComponent:NSUUID.UUID.UUIDString];
                    char *failure = MBConvertMaps((void *)data.bytes, (int)data.length,
                        (char *)name.UTF8String, "json", (char *)output.fileSystemRepresentation);
                    if (failure) {
                        reply = @[@"error",[NSString stringWithUTF8String:failure] ?: @"Cannot import map definitions."];
                        free(failure);
                        [NSFileManager.defaultManager removeItemAtURL:output error:NULL];
                        return;
                    }
                    data = [NSData dataWithContentsOfURL:output options:0 error:&error];
                    [NSFileManager.defaultManager removeItemAtURL:output error:NULL];
                }
                id pack = data ? [NSJSONSerialization JSONObjectWithData:data options:0 error:&error] : nil;
                if ([pack isKindOfClass:NSDictionary.class] && [pack[@"objects"] isKindOfClass:NSArray.class] &&
                    (!pack[@"categories"] || [pack[@"categories"] isKindOfClass:NSArray.class])) {
                    reply = @[@"pack",name,pack];
                } else reply = @[@"error",error.localizedDescription ?: @"The map definitions are invalid."];
                return;
            }
            NSString *kind = @{@"openBIN":@"binary", @"openComparison":@"comparison",
                @"openProject":@"project", @"openPatch":@"patch"}[command];
            reply = @[kind,name,[data base64EncodedStringWithOptions:0]];
        }];
        if (scoped) [url stopAccessingSecurityScopedResource];
        dispatch_async(dispatch_get_main_queue(), ^{
            if (reply) [self send:reply];
            else [self fail:coordinationError.localizedDescription];
        });
    });
}

- (void)exportRequest:(NSDictionary *)request {
    NSString *command = request[@"command"];
    NSString *name = [request[@"name"] lastPathComponent];
    NSString *payload = request[@"data"];
    if (!name.length || !payload.length || [name isEqualToString:@"."] || [name isEqualToString:@".."]) return;
    [self send:@[@"status", @"Preparing export…"]];
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
        NSURL *folder = [NSFileManager.defaultManager.temporaryDirectory URLByAppendingPathComponent:NSUUID.UUID.UUIDString];
        NSURL *file = [folder URLByAppendingPathComponent:name];
        NSError *error = nil;
        NSString *failure = nil;
        if ([NSFileManager.defaultManager createDirectoryAtURL:folder withIntermediateDirectories:NO attributes:nil error:&error]) {
            if ([command isEqualToString:@"saveMaps"]) {
                NSData *json = [payload dataUsingEncoding:NSUTF8StringEncoding];
                char *message = MBConvertMaps((void *)json.bytes, (int)json.length,
                    "maps.json", "kp", (char *)file.fileSystemRepresentation);
                if (message) {
                    failure = [NSString stringWithUTF8String:message] ?: @"Cannot export the map pack.";
                    free(message);
                }
            } else {
                NSData *data = [[NSData alloc] initWithBase64EncodedString:payload options:0];
                if (!data.length || data.length > transferLimit) failure = @"The export is empty or too large.";
                else [data writeToURL:file options:NSDataWritingAtomic error:&error];
            }
        }
        dispatch_async(dispatch_get_main_queue(), ^{
            if (error || failure || self.presentedViewController) {
                [NSFileManager.defaultManager removeItemAtURL:folder error:NULL];
                if (error || failure) [self fail:failure ?: error.localizedDescription];
                return;
            }
            UIDocumentPickerViewController *picker = [[UIDocumentPickerViewController alloc] initForExportingURLs:@[file] asCopy:YES];
            [self showPicker:picker request:@{@"kind":pickerExport,@"folder":folder,@"original":request}];
        });
    });
}

- (void)userContentController:(WKUserContentController *)controller didReceiveScriptMessage:(WKScriptMessage *)message {
    if (!message.frameInfo.isMainFrame || ![message.frameInfo.request.URL isEqual:self.page] ||
        ![message.body isKindOfClass:NSDictionary.class] || self.presentedViewController) return;
    NSDictionary *request = message.body;
    NSString *command = request[@"command"];
    if (![command isKindOfClass:NSString.class]) return;
    if ([command isEqualToString:@"setTheme"] && IsTheme(request[@"data"])) {
        NSString *theme = request[@"data"];
        [NSUserDefaults.standardUserDefaults setObject:theme forKey:ThemeDefaultsKey];
        [self send:@[@"theme",theme]];
    } else if ([@[@"openBIN",@"openKP",@"openComparison",@"openPatch",@"openProject"] containsObject:command]) {
        NSArray *types = @[UTTypeItem];
        UIDocumentPickerViewController *picker = [[UIDocumentPickerViewController alloc] initForOpeningContentTypes:types asCopy:NO];
        [self showPicker:picker request:@{@"kind":command}];
    } else if ([@[@"export",@"saveMaps",@"savePatch",@"saveProject"] containsObject:command] &&
        [request[@"name"] isKindOfClass:NSString.class] && [request[@"data"] isKindOfClass:NSString.class]) {
        [self exportRequest:request];
    }
}

- (void)documentPicker:(UIDocumentPickerViewController *)picker didPickDocumentsAtURLs:(NSArray<NSURL *> *)urls {
    NSDictionary *context = [self.requests objectForKey:picker];
    [self.requests removeObjectForKey:picker];
    NSURL *url = urls.firstObject;
    if ([context[@"kind"] isEqual:pickerExport]) {
        NSDictionary *request = context[@"original"];
        NSString *command = request[@"command"];
        NSString *name = url.lastPathComponent ?: request[@"name"];
        [NSFileManager.defaultManager removeItemAtURL:context[@"folder"] error:NULL];
        if ([command isEqual:@"saveProject"]) [self send:@[@"projectSaved", name, request[@"projectToken"] ?: @0]];
        else if ([command isEqual:@"saveMaps"]) [self send:@[@"mapsSaved",name]];
        else [self send:@[@"status", [@"Exported " stringByAppendingString:name]]];
    } else if (context && url) {
        [self readFile:url command:context[@"kind"]];
    }
}

- (void)documentPickerWasCancelled:(UIDocumentPickerViewController *)picker {
    NSURL *folder = [self.requests objectForKey:picker][@"folder"];
    if (folder) [NSFileManager.defaultManager removeItemAtURL:folder error:NULL];
    [self.requests removeObjectForKey:picker];
    [self send:@[@"status", @"Cancelled"]];
}
@end

@interface SceneDelegate : UIResponder <UIWindowSceneDelegate>
@property (nonatomic, strong) UIWindow *window;
@end
@implementation SceneDelegate
- (void)scene:(UIScene *)scene willConnectToSession:(UISceneSession *)session options:(UISceneConnectionOptions *)options {
    UIWindowScene *windowScene = (UIWindowScene *)scene;
    self.window = [[UIWindow alloc] initWithWindowScene:windowScene];
    self.window.rootViewController = [Workspace new];
    [self.window makeKeyAndVisible];
}
@end

@interface AppDelegate : UIResponder <UIApplicationDelegate>
@end
@implementation AppDelegate
@end

int main(int argc, char **argv) {
    @autoreleasepool {
        return UIApplicationMain(argc, argv, nil, NSStringFromClass(AppDelegate.class));
    }
}
