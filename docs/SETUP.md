# Set up Weissach on your Mac

You need macOS 13 Ventura or later. Weissach works on Apple silicon and Intel.

macOS has no way to add an animated wallpaper to System Settings, so Weissach is a small menu bar app. It draws above your normal wallpaper and below your icons.

## Option 1: download the app

Use this if the project's Releases page has a `Weissach.zip`.

1. Download `Weissach.zip` from **Releases** and double-click it.
2. Drag **Weissach** into your **Applications** folder.
3. Double-click it. macOS will say it cannot check the app, because it has not been registered with Apple. Click **Done**.
4. Open **System Settings > Privacy & Security**, scroll down to the message about Weissach and click **Open Anyway**. You only do this once.

On macOS 13 or 14 you can also Control-click the app and choose **Open**.

## Option 2: build it yourself

This avoids the warning, because the app is made on your own Mac.

1. Open **Terminal** and install Apple's free command line tools, if you don't have them:

   ```
   xcode-select --install
   ```

2. Get the project, using the address from the green **Code** button on GitHub:

   ```
   git clone https://github.com/YOUR-NAME/weissach-wallpaper.git
   cd weissach-wallpaper
   ./install.command
   ```

Weissach is built in under a minute, copied to the Applications folder inside your home folder, and started.

## Make it feel at home

Click the little car in the menu bar.

1. **Colour.** Start with **Spektrum**, which drifts through every colour, or choose one.
2. **Appearance.** **Match System** follows light and dark mode.
3. **Open at Login.** Turn this on so it is there every morning.
4. **Use Matching Still as System Wallpaper.** The lock screen shows your normal wallpaper, not Weissach. This sets a still in the same colour, so the two match. It replaces your current wallpaper.

| Menu item | What it does |
|---|---|
| Next Scene | Changes the picture now |
| Show a Quote | Sends the little car across |
| Change Scene | How long each picture stays |
| Senna Quotes | Every scene, every third scene, or never |
| Motion | **Still** stops all movement |
| Show Photo Credits | The photographer's name, bottom left |
| Pause on Battery | Freezes the picture when unplugged. Off at first |

## If something is not right

| Problem | Try this |
|---|---|
| The picture is frozen | Low Power Mode pauses it. So does **Pause on Battery**, and covering the whole desktop with windows |
| Quotes appear without sliding | **Reduce Motion** is on in System Settings > Accessibility. Weissach follows it |
| No car in the menu bar | On a MacBook with a notch it may be hidden. Quit another menu bar app |
| "Command Line Tools are missing" | Run `xcode-select --install` and try again |
| `install.command` will not open | macOS blocks scripts from a downloaded ZIP. In Terminal, type `bash `, drag the file into the window and press Return |

## Remove it

Choose **Quit Weissach**, then double-click `uninstall.command`. If you downloaded the app, drag it from Applications to the Bin. Turn off **Open at Login** first.
