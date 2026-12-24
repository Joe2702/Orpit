#!/usr/bin/env node
// Builds Orpit's Xcode project from Capacitor's iOS template, so it can be
// regenerated at any time instead of being hand-edited in Xcode.
//
//   cd web && node ios/scripts/setup-ios.mjs
//
// `npx cap sync ios` is still the everyday command: it copies the web build in
// and writes CapApp-SPM/Package.swift, and it never touches the project file.
// This script is for the project file itself, which Capacitor only writes once
// (`cap add ios`) and knows nothing of Orpit's widget extension in. Run it
// after adding or removing a Swift file or a .strings file, or to rebuild the
// project from scratch. What it does, every time, with the same result:
//   1. Puts back any template file that's missing under ios/ (never
//      overwrites one that's there: Info.plist, the storyboards and the
//      icons are Orpit's own now).
//   2. Writes ios/App/App.xcodeproj/project.pbxproj from the template's (the
//      one `cap add ios` starts from, in @capacitor/cli), then adds what Orpit
//      needs: its bundle id, iOS 17, the entitlements, the local plugins
//      (App/Plugins), the intents and App Group code shared with the widgets
//      (Shared), the Arabic strings, the OrpitWidgets WidgetKit extension and
//      the OrpitWatch app for the Apple Watch, both embedded in the app. Every
//      Swift file in those folders is picked up, so adding one is: create it,
//      run this.
//   3. Runs `npx cap sync ios` (or `cap update ios` before the first web
//      build), so Package.swift and the web assets match.
//
// Ids in the project file are derived from names, so a rerun changes nothing
// and a diff shows only real changes. No dependencies beyond Node and tar.

import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const IOS = path.join(WEB, 'ios');
const APP = path.join(IOS, 'App');
const CLI = path.join(WEB, 'node_modules/@capacitor/cli');

// The app's id, as on Android (capacitor.config.ts). It's one project-wide
// setting, ORPIT_BUNDLE_ID, that the app's id, the widgets' (its id plus .widgets), the watch's (.watchkitapp) and the
// App Group (group.…) all follow, so if Apple says it's taken it's changed in
// one place (IOS.md). A rerun keeps the one already in the project, and the
// team chosen in Xcode, rather than putting the defaults back.
const BUNDLE_ID = 'com.orbit.app';
const IOS_VERSION = '17.0';
const WATCH_VERSION = '10.0';
// What the watch app shares: the data it's sent, and how it's sent.
const ON_WATCH = new Set(['LiveData.swift', 'OrpitStore.swift', 'WatchTalk.swift']);

// The template's own ids, which stay as they are.
const T = {
  project: '504EC2FC1FED79650016851F',
  mainGroup: '504EC2FB1FED79650016851F',
  products: '504EC3051FED79650016851F',
  appGroup: '504EC3061FED79650016851F',
  appTarget: '504EC3031FED79650016851F',
  appSources: '504EC3001FED79650016851F',
  appResources: '504EC3021FED79650016851F',
  projectDebug: '504EC3141FED79650016851F',
  projectRelease: '504EC3151FED79650016851F',
  appDebug: '504EC3171FED79650016851F',
  appRelease: '504EC3181FED79650016851F',
};

const id = (name) => createHash('md5').update(`orpit:${name}`).digest('hex').slice(0, 24).toUpperCase();
const q = (s) => (/^[A-Za-z0-9_./]+$/.test(s) ? s : `"${s.replace(/"/g, '\\"')}"`);

// ---- 1. The template ----------------------------------------------------

function extractTemplate() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'orpit-ios-'));
  execFileSync('tar', ['xzf', path.join(CLI, 'assets/ios-spm-template.tar.gz'), '-C', tmp]);
  return tmp;
}

// Template files Orpit replaced on purpose: the splash is Orpit's own.
const REPLACED = new Set(['splash-2732x2732.png', 'splash-2732x2732-1.png', 'splash-2732x2732-2.png']);

function restoreMissing(from, to) {
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    const src = path.join(from, e.name);
    const dst = path.join(to, e.name);
    if (e.isDirectory()) {
      fs.mkdirSync(dst, { recursive: true });
      restoreMissing(src, dst);
    } else if (!fs.existsSync(dst) && e.name !== 'project.pbxproj' && !REPLACED.has(e.name)) {
      fs.copyFileSync(src, dst);
      console.log(`  restored ${path.relative(WEB, dst)}`);
    }
  }
}

// ---- 2. The project file ------------------------------------------------

const swiftIn = (dir) =>
  fs.existsSync(path.join(APP, dir))
    ? fs.readdirSync(path.join(APP, dir)).filter((f) => f.endsWith('.swift')).sort()
    : [];

/** `name.strings` files under `dir/*.lproj`, as { name: [lang…] }. */
function stringsIn(dir) {
  const out = {};
  for (const lproj of fs.readdirSync(path.join(APP, dir)).filter((f) => f.endsWith('.lproj') && f !== 'Base.lproj').sort()) {
    for (const f of fs.readdirSync(path.join(APP, dir, lproj)).filter((f) => f.endsWith('.strings')).sort()) {
      (out[f] ||= []).push(lproj.replace('.lproj', ''));
    }
  }
  return out;
}

/** A project-level setting from the project file as it stands, if there is one. */
function kept(existing, key) {
  const m = existing && new RegExp(`\\n\\t\\t\\t\\t${key} = ([^;\\n]+);`).exec(existing);
  return m ? m[1].replace(/^"(.*)"$/, '$1') : null;
}

function patchProject(pbx, existing) {
  const objects = {}; // section isa → text to add
  const add = (isa, text) => (objects[isa] = (objects[isa] || '') + text);
  const fileType = (f) =>
    f.endsWith('.swift') ? 'sourcecode.swift' : f.endsWith('.strings') ? 'text.plist.strings' : f.endsWith('.entitlements') ? 'text.plist.entitlements' : f.endsWith('.xcprivacy') ? 'text.xml' : f.endsWith('.xcassets') ? 'folder.assetcatalog' : 'text.plist.xml';

  /** A file in a group; returns its reference id. */
  const fileRef = (groupPath, file) => {
    const ref = id(`file:${groupPath}/${file}`);
    add('PBXFileReference', `\t\t${ref} /* ${file} */ = {isa = PBXFileReference; lastKnownFileType = ${fileType(file)}; path = ${q(file)}; sourceTree = "<group>"; };\n`);
    return ref;
  };
  /** A localized file: a variant group with one child per language. */
  const variantGroup = (groupPath, name, langs) => {
    const ref = id(`variant:${groupPath}/${name}`);
    const kids = langs.map((l) => {
      const kid = id(`file:${groupPath}/${l}.lproj/${name}`);
      add('PBXFileReference', `\t\t${kid} /* ${l} */ = {isa = PBXFileReference; lastKnownFileType = text.plist.strings; name = ${l}; path = ${l}.lproj/${name}; sourceTree = "<group>"; };\n`);
      return `\t\t\t\t${kid} /* ${l} */,\n`;
    });
    add('PBXVariantGroup', `\t\t${ref} /* ${name} */ = {\n\t\t\tisa = PBXVariantGroup;\n\t\t\tchildren = (\n${kids.join('')}\t\t\t);\n\t\t\tname = ${name};\n\t\t\tsourceTree = "<group>";\n\t\t};\n`);
    return ref;
  };
  /** A file built into a target's phase; returns the line for the phase's list. */
  const buildFile = (target, phase, ref, name) => {
    const bf = id(`build:${target}:${ref}`);
    add('PBXBuildFile', `\t\t${bf} /* ${name} in ${phase} */ = {isa = PBXBuildFile; fileRef = ${ref} /* ${name} */; };\n`);
    return `\t\t\t\t${bf} /* ${name} in ${phase} */,\n`;
  };
  const group = (gid, name, children) =>
    add('PBXGroup', `\t\t${gid} /* ${name} */ = {\n\t\t\tisa = PBXGroup;\n\t\t\tchildren = (\n${children.map(([r, n]) => `\t\t\t\t${r} /* ${n} */,\n`).join('')}\t\t\t);\n\t\t\tpath = ${name};\n\t\t\tsourceTree = "<group>";\n\t\t};\n`);

  // -- The app's own additions (App/)
  const appSources = [];
  const appResources = [];
  const appChildren = [];
  for (const f of swiftIn('App').filter((f) => f !== 'AppDelegate.swift')) {
    const r = fileRef('App', f);
    appChildren.push([r, f]);
    appSources.push(buildFile('App', 'Sources', r, f));
  }
  const pluginsGroup = id('group:App/Plugins');
  const pluginKids = swiftIn('App/Plugins').map((f) => {
    const r = fileRef('App/Plugins', f);
    appSources.push(buildFile('App', 'Sources', r, f));
    return [r, f];
  });
  group(pluginsGroup, 'Plugins', pluginKids);
  appChildren.push([pluginsGroup, 'Plugins']);
  for (const [name, langs] of Object.entries(stringsIn('App'))) {
    const r = variantGroup('App', name, langs);
    appChildren.push([r, name]);
    appResources.push(buildFile('App', 'Resources', r, name));
  }
  appChildren.push([fileRef('App', 'App.entitlements'), 'App.entitlements']);
  // What Apple asks every app to declare: the data it collects and why.
  const privacy = fileRef('App', 'PrivacyInfo.xcprivacy');
  appChildren.push([privacy, 'PrivacyInfo.xcprivacy']);
  appResources.push(buildFile('App', 'Resources', privacy, 'PrivacyInfo.xcprivacy'));

  // -- Shared by the app and the widgets (Shared/)
  const widgetSources = [];
  const widgetResources = [];
  const watchSources = [];
  const watchResources = [];
  const sharedGroup = id('group:Shared');
  const sharedKids = swiftIn('Shared').map((f) => {
    const r = fileRef('Shared', f);
    appSources.push(buildFile('App', 'Sources', r, f));
    widgetSources.push(buildFile('OrpitWidgets', 'Sources', r, f));
    if (ON_WATCH.has(f)) watchSources.push(buildFile('OrpitWatch', 'Sources', r, f));
    return [r, f];
  });
  for (const [name, langs] of Object.entries(stringsIn('Shared'))) {
    const r = variantGroup('Shared', name, langs);
    sharedKids.push([r, name]);
    appResources.push(buildFile('App', 'Resources', r, name));
    widgetResources.push(buildFile('OrpitWidgets', 'Resources', r, name));
  }
  group(sharedGroup, 'Shared', sharedKids);

  // -- The widget extension (OrpitWidgets/)
  const widgetGroup = id('group:OrpitWidgets');
  const widgetKids = swiftIn('OrpitWidgets').map((f) => {
    const r = fileRef('OrpitWidgets', f);
    widgetSources.push(buildFile('OrpitWidgets', 'Sources', r, f));
    return [r, f];
  });
  widgetKids.push([fileRef('OrpitWidgets', 'Info.plist'), 'Info.plist']);
  widgetKids.push([fileRef('OrpitWidgets', 'OrpitWidgets.entitlements'), 'OrpitWidgets.entitlements']);
  group(widgetGroup, 'OrpitWidgets', widgetKids);

  const W = {
    target: id('target:OrpitWidgets'),
    product: id('product:OrpitWidgets.appex'),
    sources: id('phase:OrpitWidgets:Sources'),
    frameworks: id('phase:OrpitWidgets:Frameworks'),
    resources: id('phase:OrpitWidgets:Resources'),
    configs: id('configs:OrpitWidgets'),
    debug: id('config:OrpitWidgets:Debug'),
    release: id('config:OrpitWidgets:Release'),
    proxy: id('proxy:OrpitWidgets'),
    dependency: id('dependency:OrpitWidgets'),
    embed: id('phase:App:Embed'),
    embedFile: id('build:App:embed:OrpitWidgets.appex'),
  };
  add('PBXFileReference', `\t\t${W.product} /* OrpitWidgets.appex */ = {isa = PBXFileReference; explicitFileType = "wrapper.app-extension"; includeInIndex = 0; path = OrpitWidgets.appex; sourceTree = BUILT_PRODUCTS_DIR; };\n`);
  add('PBXBuildFile', `\t\t${W.embedFile} /* OrpitWidgets.appex in Embed Foundation Extensions */ = {isa = PBXBuildFile; fileRef = ${W.product} /* OrpitWidgets.appex */; settings = {ATTRIBUTES = (RemoveHeadersOnCopy, ); }; };\n`);
  add('PBXContainerItemProxy', `\t\t${W.proxy} /* PBXContainerItemProxy */ = {\n\t\t\tisa = PBXContainerItemProxy;\n\t\t\tcontainerPortal = ${T.project} /* Project object */;\n\t\t\tproxyType = 1;\n\t\t\tremoteGlobalIDString = ${W.target};\n\t\t\tremoteInfo = OrpitWidgets;\n\t\t};\n`);
  add('PBXTargetDependency', `\t\t${W.dependency} /* PBXTargetDependency */ = {\n\t\t\tisa = PBXTargetDependency;\n\t\t\ttarget = ${W.target} /* OrpitWidgets */;\n\t\t\ttargetProxy = ${W.proxy} /* PBXContainerItemProxy */;\n\t\t};\n`);
  add('PBXCopyFilesBuildPhase', `\t\t${W.embed} /* Embed Foundation Extensions */ = {\n\t\t\tisa = PBXCopyFilesBuildPhase;\n\t\t\tbuildActionMask = 2147483647;\n\t\t\tdstPath = "";\n\t\t\tdstSubfolderSpec = 13;\n\t\t\tfiles = (\n\t\t\t\t${W.embedFile} /* OrpitWidgets.appex in Embed Foundation Extensions */,\n\t\t\t);\n\t\t\tname = "Embed Foundation Extensions";\n\t\t\trunOnlyForDeploymentPostprocessing = 0;\n\t\t};\n`);
  const phase = (isa, pid, name, files) =>
    add(isa, `\t\t${pid} /* ${name} */ = {\n\t\t\tisa = ${isa};\n\t\t\tbuildActionMask = 2147483647;\n\t\t\tfiles = (\n${files.join('')}\t\t\t);\n\t\t\trunOnlyForDeploymentPostprocessing = 0;\n\t\t};\n`);
  phase('PBXSourcesBuildPhase', W.sources, 'Sources', widgetSources);
  phase('PBXFrameworksBuildPhase', W.frameworks, 'Frameworks', []);
  phase('PBXResourcesBuildPhase', W.resources, 'Resources', widgetResources);
  add('PBXNativeTarget', `\t\t${W.target} /* OrpitWidgets */ = {\n\t\t\tisa = PBXNativeTarget;\n\t\t\tbuildConfigurationList = ${W.configs} /* Build configuration list for PBXNativeTarget "OrpitWidgets" */;\n\t\t\tbuildPhases = (\n\t\t\t\t${W.sources} /* Sources */,\n\t\t\t\t${W.frameworks} /* Frameworks */,\n\t\t\t\t${W.resources} /* Resources */,\n\t\t\t);\n\t\t\tbuildRules = (\n\t\t\t);\n\t\t\tdependencies = (\n\t\t\t);\n\t\t\tname = OrpitWidgets;\n\t\t\tproductName = OrpitWidgets;\n\t\t\tproductReference = ${W.product} /* OrpitWidgets.appex */;\n\t\t\tproductType = "com.apple.product-type.app-extension";\n\t\t};\n`);
  const widgetSettings = (debug) =>
    [
      ['CODE_SIGN_ENTITLEMENTS', 'OrpitWidgets/OrpitWidgets.entitlements'],
      ['CODE_SIGN_STYLE', 'Automatic'],
      ['CURRENT_PROJECT_VERSION', '1'],
      ['GENERATE_INFOPLIST_FILE', 'NO'],
      ['INFOPLIST_FILE', 'OrpitWidgets/Info.plist'],
      ['IPHONEOS_DEPLOYMENT_TARGET', IOS_VERSION],
      ['LD_RUNPATH_SEARCH_PATHS', '(\n\t\t\t\t\t"$(inherited)",\n\t\t\t\t\t"@executable_path/Frameworks",\n\t\t\t\t\t"@executable_path/../../Frameworks",\n\t\t\t\t)'],
      ['MARKETING_VERSION', '1.0'],
      ['PRODUCT_BUNDLE_IDENTIFIER', '"$(ORPIT_BUNDLE_ID).widgets"'],
      ['PRODUCT_NAME', '"$(TARGET_NAME)"'],
      ['SKIP_INSTALL', 'YES'],
      ['SWIFT_ACTIVE_COMPILATION_CONDITIONS', debug ? 'DEBUG' : '""'],
      ['SWIFT_EMIT_LOC_STRINGS', 'YES'],
      ['SWIFT_VERSION', '5.0'],
      ['TARGETED_DEVICE_FAMILY', '1'],
    ]
      .map(([k, v]) => `\t\t\t\t${k} = ${v};\n`)
      .join('');
  for (const [cid, name] of [[W.debug, 'Debug'], [W.release, 'Release']]) {
    add('XCBuildConfiguration', `\t\t${cid} /* ${name} */ = {\n\t\t\tisa = XCBuildConfiguration;\n\t\t\tbuildSettings = {\n${widgetSettings(name === 'Debug')}\t\t\t};\n\t\t\tname = ${name};\n\t\t};\n`);
  }
  add('XCConfigurationList', `\t\t${W.configs} /* Build configuration list for PBXNativeTarget "OrpitWidgets" */ = {\n\t\t\tisa = XCConfigurationList;\n\t\t\tbuildConfigurations = (\n\t\t\t\t${W.debug} /* Debug */,\n\t\t\t\t${W.release} /* Release */,\n\t\t\t);\n\t\t\tdefaultConfigurationIsVisible = 0;\n\t\t\tdefaultConfigurationName = Release;\n\t\t};\n`);

  // -- The watch app (OrpitWatch/)
  const watchGroup = id('group:OrpitWatch');
  const watchKids = swiftIn('OrpitWatch').map((f) => {
    const r = fileRef('OrpitWatch', f);
    watchSources.push(buildFile('OrpitWatch', 'Sources', r, f));
    return [r, f];
  });
  for (const [name, langs] of Object.entries(stringsIn('OrpitWatch'))) {
    const r = variantGroup('OrpitWatch', name, langs);
    watchKids.push([r, name]);
    watchResources.push(buildFile('OrpitWatch', 'Resources', r, name));
  }
  const watchAssets = fileRef('OrpitWatch', 'Assets.xcassets');
  watchKids.push([watchAssets, 'Assets.xcassets'], [fileRef('OrpitWatch', 'Info.plist'), 'Info.plist']);
  watchResources.push(buildFile('OrpitWatch', 'Resources', watchAssets, 'Assets.xcassets'));
  group(watchGroup, 'OrpitWatch', watchKids);

  const A = {
    target: id('target:OrpitWatch'),
    product: id('product:OrpitWatch.app'),
    sources: id('phase:OrpitWatch:Sources'),
    frameworks: id('phase:OrpitWatch:Frameworks'),
    resources: id('phase:OrpitWatch:Resources'),
    configs: id('configs:OrpitWatch'),
    debug: id('config:OrpitWatch:Debug'),
    release: id('config:OrpitWatch:Release'),
    proxy: id('proxy:OrpitWatch'),
    dependency: id('dependency:OrpitWatch'),
    embed: id('phase:App:EmbedWatch'),
    embedFile: id('build:App:embed:OrpitWatch.app'),
  };
  add('PBXFileReference', `\t\t${A.product} /* OrpitWatch.app */ = {isa = PBXFileReference; explicitFileType = wrapper.application; includeInIndex = 0; path = OrpitWatch.app; sourceTree = BUILT_PRODUCTS_DIR; };\n`);
  add('PBXBuildFile', `\t\t${A.embedFile} /* OrpitWatch.app in Embed Watch Content */ = {isa = PBXBuildFile; fileRef = ${A.product} /* OrpitWatch.app */; settings = {ATTRIBUTES = (RemoveHeadersOnCopy, ); }; };\n`);
  add('PBXContainerItemProxy', `\t\t${A.proxy} /* PBXContainerItemProxy */ = {\n\t\t\tisa = PBXContainerItemProxy;\n\t\t\tcontainerPortal = ${T.project} /* Project object */;\n\t\t\tproxyType = 1;\n\t\t\tremoteGlobalIDString = ${A.target};\n\t\t\tremoteInfo = OrpitWatch;\n\t\t};\n`);
  add('PBXTargetDependency', `\t\t${A.dependency} /* PBXTargetDependency */ = {\n\t\t\tisa = PBXTargetDependency;\n\t\t\ttarget = ${A.target} /* OrpitWatch */;\n\t\t\ttargetProxy = ${A.proxy} /* PBXContainerItemProxy */;\n\t\t};\n`);
  add('PBXCopyFilesBuildPhase', `\t\t${A.embed} /* Embed Watch Content */ = {\n\t\t\tisa = PBXCopyFilesBuildPhase;\n\t\t\tbuildActionMask = 2147483647;\n\t\t\tdstPath = "$(CONTENTS_FOLDER_PATH)/Watch";\n\t\t\tdstSubfolderSpec = 16;\n\t\t\tfiles = (\n\t\t\t\t${A.embedFile} /* OrpitWatch.app in Embed Watch Content */,\n\t\t\t);\n\t\t\tname = "Embed Watch Content";\n\t\t\trunOnlyForDeploymentPostprocessing = 0;\n\t\t};\n`);
  phase('PBXSourcesBuildPhase', A.sources, 'Sources', watchSources);
  phase('PBXFrameworksBuildPhase', A.frameworks, 'Frameworks', []);
  phase('PBXResourcesBuildPhase', A.resources, 'Resources', watchResources);
  add('PBXNativeTarget', `\t\t${A.target} /* OrpitWatch */ = {\n\t\t\tisa = PBXNativeTarget;\n\t\t\tbuildConfigurationList = ${A.configs} /* Build configuration list for PBXNativeTarget "OrpitWatch" */;\n\t\t\tbuildPhases = (\n\t\t\t\t${A.sources} /* Sources */,\n\t\t\t\t${A.frameworks} /* Frameworks */,\n\t\t\t\t${A.resources} /* Resources */,\n\t\t\t);\n\t\t\tbuildRules = (\n\t\t\t);\n\t\t\tdependencies = (\n\t\t\t);\n\t\t\tname = OrpitWatch;\n\t\t\tproductName = OrpitWatch;\n\t\t\tproductReference = ${A.product} /* OrpitWatch.app */;\n\t\t\tproductType = "com.apple.product-type.application";\n\t\t};\n`);
  const watchSettings = (debug) =>
    [
      ['ASSETCATALOG_COMPILER_APPICON_NAME', 'AppIcon'],
      ['CODE_SIGN_STYLE', 'Automatic'],
      ['CURRENT_PROJECT_VERSION', '1'],
      ['GENERATE_INFOPLIST_FILE', 'NO'],
      ['INFOPLIST_FILE', 'OrpitWatch/Info.plist'],
      ['LD_RUNPATH_SEARCH_PATHS', '(\n\t\t\t\t\t"$(inherited)",\n\t\t\t\t\t"@executable_path/Frameworks",\n\t\t\t\t)'],
      ['MARKETING_VERSION', '1.0'],
      ['PRODUCT_BUNDLE_IDENTIFIER', '"$(ORPIT_BUNDLE_ID).watchkitapp"'],
      ['PRODUCT_NAME', '"$(TARGET_NAME)"'],
      ['SDKROOT', 'watchos'],
      ['SKIP_INSTALL', 'YES'],
      ['SWIFT_ACTIVE_COMPILATION_CONDITIONS', debug ? 'DEBUG' : '""'],
      ['SWIFT_EMIT_LOC_STRINGS', 'YES'],
      ['SWIFT_VERSION', '5.0'],
      ['TARGETED_DEVICE_FAMILY', '4'],
      ['WATCHOS_DEPLOYMENT_TARGET', WATCH_VERSION],
    ]
      .map(([k, v]) => `\t\t\t\t${k} = ${v};\n`)
      .join('');
  for (const [cid, name] of [[A.debug, 'Debug'], [A.release, 'Release']]) {
    add('XCBuildConfiguration', `\t\t${cid} /* ${name} */ = {\n\t\t\tisa = XCBuildConfiguration;\n\t\t\tbuildSettings = {\n${watchSettings(name === 'Debug')}\t\t\t};\n\t\t\tname = ${name};\n\t\t};\n`);
  }
  add('XCConfigurationList', `\t\t${A.configs} /* Build configuration list for PBXNativeTarget "OrpitWatch" */ = {\n\t\t\tisa = XCConfigurationList;\n\t\t\tbuildConfigurations = (\n\t\t\t\t${A.debug} /* Debug */,\n\t\t\t\t${A.release} /* Release */,\n\t\t\t);\n\t\t\tdefaultConfigurationIsVisible = 0;\n\t\t\tdefaultConfigurationName = Release;\n\t\t};\n`);

  // -- Into the file
  for (const [isa, text] of Object.entries(objects)) pbx = addToSection(pbx, isa, text);
  pbx = addToList(pbx, T.appGroup, 'children', appChildren.map(([r, n]) => `\t\t\t\t${r} /* ${n} */,\n`));
  pbx = addToList(pbx, T.mainGroup, 'children', [`\t\t\t\t${sharedGroup} /* Shared */,\n`, `\t\t\t\t${widgetGroup} /* OrpitWidgets */,\n`, `\t\t\t\t${watchGroup} /* OrpitWatch */,\n`]);
  pbx = addToList(pbx, T.products, 'children', [`\t\t\t\t${W.product} /* OrpitWidgets.appex */,\n`, `\t\t\t\t${A.product} /* OrpitWatch.app */,\n`]);
  pbx = addToList(pbx, T.appSources, 'files', appSources);
  pbx = addToList(pbx, T.appResources, 'files', appResources);
  pbx = addToList(pbx, T.appTarget, 'buildPhases', [`\t\t\t\t${W.embed} /* Embed Foundation Extensions */,\n`, `\t\t\t\t${A.embed} /* Embed Watch Content */,\n`]);
  pbx = addToList(pbx, T.appTarget, 'dependencies', [`\t\t\t\t${W.dependency} /* PBXTargetDependency */,\n`, `\t\t\t\t${A.dependency} /* PBXTargetDependency */,\n`]);
  pbx = addToList(pbx, T.project, 'targets', [`\t\t\t\t${W.target} /* OrpitWidgets */,\n`, `\t\t\t\t${A.target} /* OrpitWatch */,\n`]);
  pbx = addToList(pbx, T.project, 'knownRegions', ['\t\t\t\tar,\n']);
  pbx = pbx.replace(
    /(TargetAttributes = \{\n)/,
    [W, A].reduce((all, x) => `${all}\t\t\t\t\t${x.target} = {\n\t\t\t\t\t\tCreatedOnToolsVersion = 15.0;\n\t\t\t\t\t};\n`, '$1')
  );

  // -- The app's settings
  for (const cid of [T.projectDebug, T.projectRelease, T.appDebug, T.appRelease]) pbx = setSetting(pbx, cid, 'IPHONEOS_DEPLOYMENT_TARGET', IOS_VERSION);
  const bundleId = kept(existing, 'ORPIT_BUNDLE_ID') || BUNDLE_ID;
  const team = kept(existing, 'DEVELOPMENT_TEAM');
  for (const cid of [T.projectDebug, T.projectRelease]) {
    pbx = setSetting(pbx, cid, 'ORPIT_BUNDLE_ID', bundleId);
    // At the project level, so both targets inherit it.
    if (team) pbx = setSetting(pbx, cid, 'DEVELOPMENT_TEAM', team);
  }
  for (const cid of [T.appDebug, T.appRelease]) {
    // iPhone only: the web app's layout is a phone's.
    pbx = setSetting(pbx, cid, 'TARGETED_DEVICE_FAMILY', '1');
    pbx = setSetting(pbx, cid, 'PRODUCT_BUNDLE_IDENTIFIER', '$(ORPIT_BUNDLE_ID)');
    pbx = setSetting(pbx, cid, 'CODE_SIGN_ENTITLEMENTS', 'App/App.entitlements');
    pbx = setSetting(pbx, cid, 'SWIFT_EMIT_LOC_STRINGS', 'YES');
  }
  return pbx;
}

/** Add objects to a section, creating it (in its alphabetical place) if the template has none. */
function addToSection(pbx, isa, text) {
  const end = `/* End ${isa} section */`;
  if (pbx.includes(end)) return pbx.replace(end, `${text}${end}`);
  const block = `/* Begin ${isa} section */\n${text}${end}\n\n`;
  const next = [...pbx.matchAll(/\/\* Begin (\w+) section \*\//g)].map((m) => m[1]).find((s) => s > isa);
  if (next) return pbx.replace(`/* Begin ${next} section */`, `${block}/* Begin ${next} section */`);
  return pbx.replace(/(\t\};\n\trootObject)/, `${block}$1`);
}

/** Where an object is defined (not where a list mentions it). */
function objectStart(pbx, objectId) {
  const m = new RegExp(`\\n\\t\\t${objectId} (/\\* [^\\n]*? \\*/ )?= \\{`).exec(pbx);
  if (!m) throw new Error(`No object ${objectId}`);
  return m.index + 1;
}

/** Add entries to a list (`children = (`, `files = (`…) inside one object. */
function addToList(pbx, objectId, key, entries) {
  const start = objectStart(pbx, objectId);
  const end = pbx.indexOf('\n\t\t};', start);
  const open = pbx.indexOf(`\t${key} = (`, start);
  if (start < 0 || open < 0 || open > end) throw new Error(`No ${key} in ${objectId}`);
  const close = pbx.indexOf('\t\t\t);', open);
  return pbx.slice(0, close) + entries.join('') + pbx.slice(close);
}

/** Set one build setting in a configuration, replacing it or adding it. */
function setSetting(pbx, configId, key, value) {
  const start = objectStart(pbx, configId);
  const end = pbx.indexOf('\n\t\t};', start);
  let block = pbx.slice(start, end);
  const line = new RegExp(`\\n\\t\\t\\t\\t${key} = [^\\n]*;`);
  block = line.test(block) ? block.replace(line, `\n\t\t\t\t${key} = ${q(value)};`) : block.replace('buildSettings = {', `buildSettings = {\n\t\t\t\t${key} = ${q(value)};`);
  return pbx.slice(0, start) + block + pbx.slice(end);
}

// ---- Run --------------------------------------------------------------------

const tmp = extractTemplate();
try {
  console.log('Orpit iOS project');
  fs.mkdirSync(IOS, { recursive: true });
  restoreMissing(tmp, IOS);
  const template = fs.readFileSync(path.join(tmp, 'App/App.xcodeproj/project.pbxproj'), 'utf8');
  const target = path.join(APP, 'App.xcodeproj/project.pbxproj');
  const existing = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : null;
  fs.writeFileSync(target, patchProject(template, existing));
  console.log('  App.xcodeproj: App + OrpitWidgets + OrpitWatch');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
// Capacitor's own step: CapApp-SPM/Package.swift from the plugins in
// package.json (it reads iOS 17 from the project just written) and, with a
// web build, the web app copied in. `update` alone when there's no build yet.
const dist = fs.existsSync(path.join(WEB, 'dist/index.html'));
execFileSync('npx', ['cap', dist ? 'sync' : 'update', 'ios'], { cwd: WEB, stdio: 'inherit' });
if (!dist) console.log('  No web/dist yet: run `npm run build` and `npx cap sync ios` before building in Xcode.');
// The ready-made automations name the app by its id (bank-shortcut.mjs).
const projectId = kept(fs.readFileSync(path.join(APP, 'App.xcodeproj/project.pbxproj'), 'utf8'), 'ORPIT_BUNDLE_ID');
const shortcutFor = fs.readFileSync(path.join(IOS, 'scripts/bank-shortcut.for'), 'utf8').trim();
if (projectId !== shortcutFor) console.log(`  The bank and Apple Pay shortcuts are for ${shortcutFor}, not ${projectId}. Make them again: ORPIT_BUNDLE_ID=${projectId} node ios/scripts/bank-shortcut.mjs`);
