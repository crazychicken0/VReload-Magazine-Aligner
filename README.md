# VReload Magazine Aligner

Lines up a modded gun's magazine with your hand for [VReload](https://github.com/crazychicken0/VReload), the physical
reloading mod for Fallout 4 VR. You see the magazine in the hand FRIK draws, drag it to where it should be, and download
the result as a small add-on mod.

![The aligner: a hand holding a magazine, with handles to move it](docs/screenshot.png)

VReload knows how the hand holds the base game's magazines from the game's own reload animations. A mod that swaps a gun's
mesh but keeps those animations, such as a 10mm pistol replacer, gets the same hold, which rarely fits its magazine.
This tool fixes that, and it works for guns with animations of their own too.

## Get it

Download [`VReload-Magazine-Aligner.html`](https://github.com/crazychicken0/VReload-Magazine-Aligner/raw/main/VReload-Magazine-Aligner.html)
(right-click, _Save link as_) and open it in your browser. There's nothing to install, and it works offline: your files
stay on your computer. Chrome or Edge is best, as they can save straight over your add-on's file.

The hold needs a VReload version that reads `[Holds]`, which is **newer than 0.3.0**. Older ones use only the magazine's
open end and ignore the rest.

## Use it

1. **Open the gun mod:** its `.ba2`, its `.nif` files, or its whole folder (in Mod Organizer 2, right-click the mod and
   pick _Open in Explorer_). Choose the magazine in the list. Where there are files ending in `_1`, those are the ones you
   see in VR.
2. **Show the real hand:** open `Fallout4 - Meshes.ba2` from the game's `Data` folder. Without it you get a simple stand-in
   in the same pose. The browser remembers the hand, so this is needed once. The archive also has the vanilla
   magazines, shown as a green ghost to compare with.
3. **Pick the gun it reloads like.** The magazine starts where VReload puts it now. If you change the gun, press
   _Use this gun's hold_.
4. **Line it up.** Drag the handles, type numbers, or use the − and + buttons.
5. **Check the yellow ball**, the end of the magazine that sticks out of the gun. It's found by itself if the magazine has
   rounds in it; otherwise it's a guess.
6. **Download the mod** and install the `.zip` with your mod manager.

Do the same for each of the mod's magazines before you download: they all go in one add-on. Open an add-on's `.toml` to
carry on with it later.

| Key           | Does                         |
| ------------- | ---------------------------- |
| W / E / R     | Move / turn / set open end   |
| Ctrl (held)   | Snap while dragging          |
| Ctrl+Z        | Undo                         |
| Mouse         | Left turns the view, right moves it, wheel zooms |

### Tune it while you play

Install the add-on once, then use _Save .toml_ and save over the installed file
(`F4SE\Plugins\VReload\Magazines\<name>.toml` in the mod's folder). VReload reads it again each time you take a magazine
from the pouch, so you can go back and forth without restarting the game.

## What it can't do

- **Skinned magazines** (bound to bones) can't be shown in the hand by VReload. Their open end still works.
- **Left-handed mode:** the hold is the left hand's, so VReload doesn't use it there.
- **Two guns with the same shape name** share a hold, as VReload finds a magazine by its shape's name. A replacer that
  keeps the vanilla name is fine, since it replaces that magazine anyway.
- How the magazine goes into the gun isn't set here: VReload follows the gun's own mesh for that.

## The file it writes

```toml
# each magazine's open end, in its shape's own space
[Magazines]
MyRifleMag = [0.050, -0.670, -1.800]

# how the hand holds each: the shape in the wrist's space
[Holds]
MyRifleMag = { position = [8.344, -5.813, 2.897], rotation = [[0.315, 0.0039, -0.9491], [0.9434, -0.1108, 0.3127], [-0.104, -0.9938, -0.0386]] }
```

The wrist is the `LArm_Hand` bone, and each row of the rotation is where the shape's x, y or z axis points in its space.
VReload's [add-on guide](https://github.com/crazychicken0/VReload/blob/main/docs/ADDONS.md) has the rest.

## Build it

Needs Node.js 22 or later; the tests also use Python 3.

```bash
npm install
npm test
npm run build      # writes VReload-Magazine-Aligner.html
```

`data/frik-hand.json` is the left hand's finger bones as FRIK poses them, and `data/vanilla-magazines.json` where VReload
holds the base game's magazines, both recorded in the game. No game files are in this repository.

## License

GPL-3.0-or-later. It bundles [three.js](https://threejs.org) (MIT) and
[smol-toml](https://github.com/squirrelchat/smol-toml) (BSD-3-Clause).
