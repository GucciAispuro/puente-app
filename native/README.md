# AI Micro helper

Puente uses `micro-helper.swift` to talk to the optional AI Micro on macOS.
The JavaScript server and the web interface can run without this device.

With the Xcode Command Line Tools installed, run `npm run micro:build` from
the repository root. The compiler writes `build/micro-helper`. The packaging
command runs this step automatically and skips it on other platforms.

See [AI Micro setup](../docs/micro.md) for the controls and permissions.
