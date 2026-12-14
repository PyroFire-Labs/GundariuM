# GundariuM Unity PvE playtest

Open the `unity/` folder in Unity 6.3 LTS (`6000.3.0f1`), open `Assets/Scenes/Arena.unity`, and press Play. The scene is on the build list. Use a portrait Game view for the phone layout.

Choose attacks or tactical actions against the Sentinel. The battle shows both HP totals, shield and jam duration, limit break charge for the next action, and the result of the last round. Restart reproduces the same battle seed.

The C# battle engine follows [C4pt41nCrunch’s tactical combat engine](https://github.com/C4pt41nCrunch/GundariuM/blob/40bebbe8848407bb62c570b0d9e7432ecd7677ea/battleEngineV2.ts), including its random roll order and timing of shield and jam effects. The interactive scene gates shield and special choices using the state at the start of the next round. Its two offline sample combatants use placeholder names and stats.

For phone review, build the Arena scene with a Web Build Profile and serve the output over HTTPS. Check legibility, tap targets, restart, and orientation on the target phone before sharing the link with playtesters.

This slice covers one offline battle. The roguelike run loop, progression, GundariuM art and card import, wallet and minting, battle receipts, and multiplayer are pending.
