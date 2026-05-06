#!/usr/bin/env node
import { Command } from "commander";
import { registerAccount } from "./commands/account";
import { registerConnectors } from "./commands/connectors";
import { registerDelete } from "./commands/delete";
import { registerInspect } from "./commands/inspect";
import { registerList } from "./commands/list";
import { registerListen } from "./commands/listen";
import { registerLogin } from "./commands/login";
import { registerPause } from "./commands/pause";
import { registerResume } from "./commands/resume";
import { registerSubscribe } from "./commands/subscribe";

const program = new Command()
	.name("eventmeshcc")
	.description("Eventmesh CLI — subscribe to real-world events")
	.version("0.1.5");

registerLogin(program);
registerAccount(program);
registerConnectors(program);
registerSubscribe(program);
registerList(program);
registerInspect(program);
registerPause(program);
registerResume(program);
registerDelete(program);
registerListen(program);

program.parse();
