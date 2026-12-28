# Plain WebSockets instead of a multiplayer framework

Client and server are TypeScript (Phaser in the browser, Node.js on the server), talking over plain WebSockets with our own spatial grid deciding what each player is told about. Colyseus was the obvious alternative, but its documentation warns that `StateView`, its per-client visibility feature, is not optimized for large datasets, and a persistent world littered with items is one.
