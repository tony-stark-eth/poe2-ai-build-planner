PoE2 Build Planner picks a Path of Exile 2 class, shows its passive tree and works out the numbers of your build with Path of Building 2. It also suggests where to spend the next passive points.

Not affiliated with or endorsed by Grinding Gear Games.

## Which file

- Windows: `poe2-planner-<version>-windows-setup.exe`
- macOS: `poe2-planner-<version>-macos.dmg` (Apple Silicon and Intel)
- Linux: `poe2-planner-<version>-linux.AppImage` (or the `.deb`)
- Android: `poe2-planner-<version>-android-preview.apk`

## Windows shows a warning

The installer is not signed yet, so Windows may say "Windows protected your PC". Click "More info", then "Run anyway".

## macOS refuses the first start

The app is not signed with an Apple developer certificate. Open System Settings, "Privacy & Security", and click "Open Anyway". The macOS package has not been tried on a real Mac yet.

## Check the download

`SHA256SUMS.txt` lists a checksum for every file. In the folder with the downloads:

- Linux: `sha256sum --check --ignore-missing SHA256SUMS.txt`
- Windows (PowerShell): `Get-FileHash <file> -Algorithm SHA256`, then compare the result with the line in `SHA256SUMS.txt`
