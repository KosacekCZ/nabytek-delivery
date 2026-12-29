# Nábytek delivery

3D arcade furniture delivery in three cities and Dolní Břežany. Four modes: Race, against three AI vans, Drift, a plain race without deliveries, Express, against the clock in
an open city, and Mayhem, the same with sabotage and police. Three.js, TypeScript, Vite.

    npm install
    npm run dev      # dev server
    npm test         # headless simulation tests
    npm run build    # dist/index.html and dist/audience.html, each self-contained

## Race rules

- Drive through furniture to load it. A full vehicle swaps its cheapest piece for a pricier one.
- There are 5 checkpoints per lap, the last at the finish. Only the first player to reach each one sells, and sells
  everything on board. The others keep their load for the next checkpoint.
- Roundabouts can be passed on either side. The island in the middle is solid.
- Most money wins. The race ends when the last checkpoint is sold.

## Drift rules

- No furniture: the first van over the line after the last lap wins. The race ends once every player is home, or 45 seconds after the first van. Prizes go by place, for each lap (`RACE` in `src/sim/drift.ts`).
- Hold Space in a bend to drift. The van keeps to that side until the key is let go: steering into the bend tightens the line, steering against it widens it.
- Letting go pays out a burst of speed. There are three steps, shown by the colour of the sparks and the bar. A hard knock loses the charge.
- Items as in Race, plus burst water mains and propane bottles, without those that block the track: barricades, stone figures and roadworks.
- The fastest time for each map and number of laps is kept in the browser.

It is Race with `settings.drift` set. Handling, burst, finish and prizes are in `src/sim/drift.ts`, what turns up in the boxes under `drift` in `src/sim/items.ts`, how the computer drifts in `slideNow` in `src/sim/ai.ts`, the display in `src/game/driftHud.ts`.

## Express rules

- Stop in a coloured ring to load an order, then get it to the customer before they cancel. The arrow beside the clock points straight at the drop-off; the map shows the way by road.
- The fee starts at 1 800 Kč and grows with distance, pieces and value. Fast deliveries pay up to 1.5 times as much.
- With an order on board, close calls, drifts and jumps earn tips, more for each one in a row. Hard knocks cut the fee.
- The shift is 3 or 5 minutes, or open-ended with each delivery adding time.

## Mayhem rules

Ten minutes in the open city, always with four players: the computer drives for whoever is missing, at the pace chosen under Rivals. Most money wins.

- Everyone starts in a different part of the city. The map shows where the others are, and their names float over them, on foot and in any vehicle.
- Everyone has offers of their own, which nobody else sees or can take. Every crash and trap costs part of the fee, and at 0 % the order is lost.
- Three item slots, on the keys 1, 2 and 3 by their place on the keyboard, so + ě š on a Czech one. In a vehicle, E uses the first full slot.
- Enter gets in and out of any vehicle without a driver: the others' vans, traffic, bulldozers, e-scooters and trams. What you leave stays there unguarded. A driver can take one person along,
  who gets the wheel when the driver leaves. On foot the mouse turns the camera, WASD walks where it looks, and Shift runs. On a phone, drag the picture or use the steering buttons.
  Items work the same. Whoever is run over lies down for two seconds.
- F or a click punches, on foot and with free hands. Whoever is hit falls and drops what they carry, which pays like any sabotage. Passers-by count like those run over.
- E-scooters stand on the pavements. They fit between cars, and deliver at the door without getting off, but any real hit throws the rider and the furniture off.
- Once per game, somewhere between minute 1:30 and 4:30, a tank or a helicopter appears on a side street, and nobody is told until someone takes it. The police are after whoever does.
  The tank fires with E and pushes everything aside. The helicopter goes up with Space and down with Shift, flies over the houses and drops propane bottles with E.
- A barricade takes 95 % of the speed and breaks. The Dekorace is 1.5 times as large and heavier.
- Furniture is delivered by hand, at the door. Getting out at the customer's brings it along; elsewhere E takes it out, picks it up, puts it down or loads it. The stack sways, and falls in
  sharp turns or when someone runs into its bearer. Orders can be fetched on foot too.
- E also takes furniture out of someone else's vehicle that stands still. It pays 60 % of the fee.
- Vehicles take damage from traps, rams and walls, and blow up at zero. A hard hit takes one through the railing into the river, in a city that has one. Either way it is gone, and its
  driver needs another.
- Rare items, in golden bubbles: Road under construction closes a street with a bulldozer, gravel, cones and barricades. Furniture sale draws a crowd onto the road. Burst water main throws vans up.
  Car crash sends a black SUV into two or three cars, which close the road for half a minute. Propane bottle blows up whoever touches it.
- Sabotage pays: 1 500 Kč whenever someone runs into your trap, 4 000 Kč if it finishes off their order, 6 000 Kč for a destroyed vehicle. The same victim pays again after 4 seconds.
- The third pedestrian brings two police cars. Staying within 7.5 m of one for 1.5 s, nearly standing, is an arrest; on foot, being within 3.6 m. Being 80 m away from all of them for 8 s
  shakes them off and clears the record.
- Whoever is arrested keeps their money, watches the others (left and right switch) and gets an item every 8 seconds, which lands in front of the one they watch.
  The first trap that gets someone sets them free, on foot in front of the hospital. If everyone is arrested, the first one is let go.
- Every two minutes something happens to the city: a strike (trams and traffic stand still), a blackout (no lamps, map or arrow), a snowstorm, or a golden sofa that pays five times the
  fee and shows whoever has it on everyone's map. All four come, in a different order each time.
- Everyone has a secret objective. It pays 4 000 to 10 000 Kč as soon as it is reached, and a new one follows, as many as one can manage. The results reveal them.
- Bounties: B and then 1, 2 or 3 puts 2 000 Kč of your own on a rival's head, up to 20 000 Kč on each. Whoever destroys their vehicle, or throws them off an e-scooter, collects it.
  The house adds 5 000 Kč on whoever leads, again 45 seconds after each time it was paid out. What nobody has collected by the end goes to the one it was on.
- In the final minute fees double and the police are after everyone. The results have awards.

It is Express with `world.mayhem` set. Rules, balance and police are in `src/sim/mayhem.ts`, vehicles in `vehicles.ts`, furniture in hand in `cargo.ts`, events in `cityEvents.ts`, punches in `fists.ts`, the tank and the helicopter in `arsenal.ts`,
objectives and awards in `goals.ts`, bounties in `bounty.ts`, the river in `overboard.ts` and the computer's players in `bots.ts`, the odds and strength of items under `mayhem` in
`src/sim/items.ts`. Drawing: `src/render/mayhemView.ts` (police, signs), `ridesView.ts` (other vehicles), `goodsView.ts` (furniture on the ground) and `figure.ts` (drivers on foot). Where the cars of a crash are follows from the tick (`wreckAt`), so only their
resting places are sent.

## Best moments

While a game runs, its best moments are kept: explosions, dips in the river, bounties, arrests, thefts. Up to four of them play behind the results, in slow motion where it
matters. What counts and how much is in `momentOf` in `src/game/replay.ts`. They are filmed in each browser separately and never sent or saved.

## Items and street furniture

In Race and Express, drive through a bubble to pick up an item and press E (or its button on a phone) to use it. You can hold one at a time.

- Banana peel: whoever hits it spins round. Engine oil: a puddle that takes the grip away and stays.
- Super nitro: 2.5 seconds, faster than the boost and free of it.
- Barricade: stops slow vans and costs fast ones most of their speed. Dekorace: a stone figure, a solid object that slides, topples and rolls when hit.
- Lamp posts fall over. Fire hydrants throw the van that breaks them about 2 m up. Both are back after a minute.

Everything is put down behind the van. In a race the computer drivers use items too. In Express, traffic slips on them and queues behind barricades.

## Pedestrians

In Express, people walk and jog on the pavements and use the zebra crossings, where traffic stops for them. Whoever is hit by a van, by
a car that was knocked off its lane or by a flying stone figure goes limp and flies off, and is back on their feet 20 seconds later.
It costs the van a little speed, and neither earns nor costs money.

- `src/sim/pedestrians.ts`: how many there are, where they walk and what knocks them over. Their place depends only on the seed and the tick, so
  only hits are sent to other players.
- `src/render/ragdoll.ts`: the walk and the falling body, as joints. It is only for show and may differ between computers.
- `src/render/pedestrians.ts`: looks and drawing.

## Weather

Half of all races and shifts are dry, a quarter have rain and a quarter have snow, whatever the time of day. In both modes, rain and
more so snow lengthen braking, lower the speed a bend can be taken at and let the van slide further. Computer drivers and traffic
slow down to match. Express gives more time for a delivery, and more time on the clock for each one. With friends, the host's
browser picks the weather for everyone.

- Chances and handling: `src/sim/weather.ts`. Skies: `OVERCAST` in `src/render/themes.ts`. Drops, flakes, wet and snowy surfaces:
  `src/render/weather.ts`.
- In the dev build, `game.startRace(false, 'snow')` in the console forces it.

## Money, crates and cosmetics

The money of every finished game, in both modes and with friends, goes to the player's garage. In a race furniture sells for 60 % of
its shop price (`PICKUP.saleShare`), in Express every fee is tripled (`EXPRESS.payout`). A cardboard crate costs 50 000 Kč
and holds one item. The chances are 55 % for a colour, 25 % for rims, a hat or
glasses, 15 % for a nitro flame or a trail and 5 % for a special
vehicle; within these every item is equally likely. An item the player already has pays back half of the price.
The garage keeps the rest a secret: until an item is
found it only counts towards its rarity. Items are only for show: a special vehicle drives like the van picked on the title screen.

The Courier is free. The other vans cost 50 000 Kč each (`price` in `CAR_SPECS`) and are unlocked on the title screen, for every mode.
A locked van can be looked at there, but the player drives the last one they had. Computer drivers use all of them.

- `src/game/cosmetics.ts`: price, chances and the list of items. Ids are places in the lists and are saved in browsers, so add at
  the end and never reorder. A new special vehicle also needs a body in `src/render/specialCars.ts`, a new rim a style in `rims.ts`,
  a new hat or glasses a model in `accessories.ts`. A driver wears one of each.
- `src/game/locker.ts`: what a player has. It keeps the money earned per device and every crate ever opened with its price and refund terms, and what was paid for each van. These only grow, and
  the balance and items follow from them, so merging an old profile code neither loses nor duplicates anything. Crates are
  saved before their animation starts.
- `src/game/garage.ts` is the window, `src/render/unboxing.ts` the animation, `src/render/trail.ts` the trails.

Other players see your items: their ids travel once, with your name and vehicle. They are checked to exist, not to be owned.

## Layout

- `src/sim/`: the race itself. Fixed 60 Hz, no DOM or Three.js, state is plain JSON.
- `src/render/`: draws a `World` with interpolation; never writes to it.
- `src/game/`: keyboard and touch input, HUD, audio.
- `src/main.ts`: modes and the fixed-step loop.

## Changing content

- Driver names: `src/game/people.ts`. Their models: `src/render/character.ts`.
- Products, prices and weights: `src/sim/catalog.ts`. Their models: `src/render/furniture.ts`, same order.
- Delivery rules: `src/sim/delivery.ts`, with `CHECKPOINTS` and `PICKUP` in `src/sim/config.ts`.
- Car handling, capacity and AI difficulty: `src/sim/config.ts`. Car bodies: `src/render/carModel.ts`, same ids.
- Items: rules and balance in `src/sim/items.ts`, where they and the lamps and hydrants are in `src/sim/field.ts`, models in
  `src/render/itemsView.ts`. How the computer uses them: `itemNow` in `src/sim/ai.ts`.
- Express rules and balance: `EXPRESS` in `src/sim/express.ts`. Street plans: `src/sim/layouts.ts`, as named
  junctions and the streets between them, with roundabouts, open blocks and the river. `src/sim/city.ts` turns a plan into streets, ramps, stops and routes. Traffic: `src/sim/traffic.ts`. Drawing: `src/render/openCity.ts` (static) and `expressView.ts` (moving).
- Trams (Express, Praha): the line is `tram` in the city's street plan, a closed loop of junctions. Kinds, speeds and rules are in `src/sim/trams.ts`,
  the models in `src/render/tramModels.ts`, rails and wires in `src/render/trams.ts`. No ramps are placed on tram streets.
- Ad posters: pictures in `src/render/posters/`, listed in `src/render/posters.ts`. Those on houses are placed by `houseBuilder` in
  `city.ts`, the billboards along race tracks by `buildTrackside` in `environment.ts`.
- Race maps: street corners, roundabouts and cobbles in `src/sim/maps.ts`, colours by day and night in `src/render/themes.ts`, buildings and landmarks in `src/render/city.ts`,
  the river and bridges in `water.ts`, the middles of roundabouts in `roundabout.ts`.

Each race or shift has a 50% chance of being at night (`startRace` in `src/main.ts`). In the dev build,
`game.startRace(true)` in the console forces it.

## Cities

- Praha: a river with bridges, winding embankments and cobbled lanes round the Old Town square. Three trams circle through it in Express: a 15T, a K2 and a 14T.
  They cannot be moved, ring at vans in their way, and wait for whatever is on the track. Other traffic keeps junctions clear for them.
- Brno: ring roads round a cathedral on a hill.
- Ostrava: long straight avenues with tram tracks, one of them diagonal, a crescent and works yards.

Famous buildings, simplified and smaller than life, stand among the houses in every mode:

- Praha: Týn Church, National Theatre, Dancing House, National Museum, St Nicholas, the castle and the television tower. In the open city also Charles Bridge with its towers, the astronomical clock, the Petřín lookout tower and the Letná metronome.
- Brno: Old Town Hall with the dragon, Villa Tugendhat, Janáček Theatre, the Red Church, Pavilion A, Petrov and Špilberk. In the open city also the statue of Jošt.
- Ostrava: New City Hall, Cathedral of the Divine Saviour, Silesian Ostrava Castle, Gong, Bolt Tower on its blast furnace and the Ema heap. In the open city also the OSTRAVA!!! letters.

Their models are in `src/render/sights.ts`. Which street each one faces is under `sights` in the street plan, and what stands free in a square or park under `standing`, with the radius
that is solid. `src/render/sightLots.ts` finds the exact lot, and has their places along the race tracks.

Benches and trash cans stand along the streets, in the squares and behind the race barriers. In the open city they fly off when hit, like the boxes and cones (`PROP` in `src/sim/city.ts`).
The avenues have tram stops, and the trams in Praha stand at each of theirs for 3.5 seconds. Their models are in `src/render/streetFurniture.ts`.

These three cities are inspired by the real ones, not maps of them.

Dolní Břežany is a map of the real town, stretched by a fifth to make room for the wide race road. The circuit follows its streets, and houses, ponds, woods and side streets stand where
OpenStreetMap has them, with heights from EU-DEM. `tools/town.py` turns that data into `src/render/brezanyData.ts` and `src/sim/brezanyRelief.ts`; `src/render/brezany.ts` builds the town.
The castle, ELI Beamlines and the sports hall are modelled after photos. Colours of ordinary houses, the town hall, HiLASE and the statues on the roundabouts are guesses.
It has no street plan in `src/sim/layouts.ts` yet (`hasCity`), so it is offered for races only, not Express or Mayhem.
The data is © OpenStreetMap contributors under the ODbL, and the credit under the map choice has to stay.

`npm test` checks that every map is drivable, the cars stay within 4% of each other, and each difficulty feels different.

## Music

The soundtrack is written as text in `src/game/score.ts`: chords, melodies and drum patterns for each tune. `src/game/synth.ts`
renders a tune when it is first needed, and `src/game/music.ts` plays it. There are no audio files. One tune each for the menu,
Praha, Brno, Ostrava (in both modes) and the results.

The Settings page has sliders for the music, for all other sounds and for friends' voices. The browser remembers them. M mutes everything, N switches the music off and on.

## Player profile

A name with a random id, totals and records, all in the browser's `localStorage` (`src/game/profile.ts`, `records.ts`). There is no
server, so names are not unique and players can edit their own numbers. A profile code holds everything as text, to move it to another
device. Codes are checked before use; keep `parse` and `addRecords` strict when adding fields.

## Settings

The Settings button opens a page (`src/game/settings.ts`, `index.html`) with the volume sliders, the microphone and a switch for the
clouds, which some browsers draw wrongly. Everything is kept in the browser.

## Voice chat

Players in a room can talk to each other. Turning on the microphone in the settings makes the browser ask for permission; without one
a player still hears the others. By default a player is heard while holding V or the Talk button; "Always" leaves the microphone open,
and V then mutes it. The microphone is in use only in a room and while the settings are open.

- In a game a voice comes from where its player is: full volume up to 12 m, silent from 160 m (`EARSHOT` in `src/net/voice.ts`). On the
  menus, on the results and for whoever waits for the next game, distance does not count.
- Every pair of browsers has its own WebRTC audio connection. The room only passes on the signals that set it up.
- It never goes through the relay (TURN), as voice would use up the free data volume. Two players who can only reach each other through
  it play together but do not hear each other; the settings say so.

## Playing with friends

"Play with friends" opens a room for up to 4 players, in both modes. The others join with its code or link
(`?room=CODE`). Whoever opened the room picks the mode, map and rules, and starts. In a race the computer drives the free
vans. In Express everyone shares the city, the orders and the clock, and the most money wins. In Mayhem the computer fills the free places too. The profile's totals count
these games, but its records count solo games only.

There is no game server. The browsers connect to each other over WebRTC. The free public [PeerJS](https://peerjs.com) service
introduces the players and needs no key or account. Google's and Cloudflare's public STUN servers help browsers find their own address.
Where a router or firewall prevents a direct connection, the encrypted game data needs a relay (TURN server). PeerJS no longer
runs any, so put the address of a list of them in `.env`, for example from a free [Metered](https://www.metered.ca) account:

```
VITE_ICE_SERVERS_URL=https://<app>.metered.live/api/v1/turn/credentials?apiKey=<key of one credential>
```

This key ends up in the page, which Metered allows. Its secret key must not. Without a relay, some players cannot join. A relayed
game uses about 25 MB an hour for each guest, headers included. Metered counts it twice, on the way in and on the way out.

### Audience and big screen

Besides the 4 players a room takes up to 40 phones and 3 big screens. In the room, "Open big screen" opens a page for a projector, with a camera that goes where the action is, the standings and a QR
code. Scanning it opens `audience.html`, a small page that shows no 3D. "Use this page as the big screen" does the same on a computer that has only the room's code.

- Everyone on a phone starts with 5 000 Kč of play money, which has nothing to do with the garage, and bets it on who wins. The odds follow the standings, and bets close after three quarters of the game.
  Money carries over between the games of one room, also after reloading the page.
- In Mayhem the phones choose between three city events before each one. Without votes it is the one that would have come anyway.
- Phones get a few hundred bytes of text about once a second. A big screen gets the same data as a guest does. Neither takes part in the voice chat.
- Rules: `AUDIENCE` in `src/net/audience.ts`. Pages: `src/game/bigScreen.ts`, `src/game/director.ts` (the camera), `src/audience/`. `npm run build` writes `dist/index.html` and `dist/audience.html`; publish both, side by side.

- `src/net/peer.ts` makes the connections, `src/net/room.ts` keeps the list of players.
- `src/net/play.ts` runs a shared game. The host's browser runs the real simulation and sends its state 20 times a
  second. Guests send their keys, drive their own copy of the world ahead without waiting, and correct it as news arrives.
- `src/net/codec.ts` packs the state into bytes: only what differs from what the previous message leads to expect. New fields of
  `Snap` go in its `KEYS`. Traffic is sent only when it strays from a straight line.
- `src/net/protocol.ts` holds the messages. Raise `VERSION` when they or the simulation change.
