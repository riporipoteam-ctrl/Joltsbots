# Lets Xcode 26.3's Swift compiler build expo-modules-jsi (written for Xcode 27).
import glob, re
SRC = "node_modules/.pnpm/expo-modules-jsi@*/node_modules/expo-modules-jsi/apple/Sources/ExpoModulesJSI/Runtime/Values/JavaScriptObject.swift"
for p in glob.glob(SRC):
    s = open(p).read()
    if "_JoltsUnsafeSendable" in s:
        continue
    s = s.replace("    nonisolated(unsafe) let slot = buffer.baseAddress!\n",
                  "    nonisolated(unsafe) let slot = buffer.baseAddress!\n    let boxedSlot = _JoltsUnsafeSendable(value: slot)\n", 1)
    s = s.replace("        try encode(JavaScriptValue.Slot(slot), runtime)\n",
                  "        try encode(JavaScriptValue.Slot(boxedSlot.value), runtime)\n", 1)
    s += "\nstruct _JoltsUnsafeSendable<T>: @unchecked Sendable { let value: T }\n"
    open(p, "w").write(s)
    print("patched", p)
for p in glob.glob("node_modules/.pnpm/expo-modules-jsi@*/node_modules/expo-modules-jsi/apple/ExpoModulesJSI.podspec"):
    s = open(p).read().replace("s.swift_version  = '6.0'", "s.swift_version  = '5.0'")
    open(p, "w").write(s); print("podspec", p)
