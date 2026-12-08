#!/usr/bin/env node
// Minimal notifier stub for the working protocol. Step 0.4 replaces this with
// the real nodemailer version; until then it prints and logs the message.
import { appendFileSync } from "node:fs";

const message = process.argv.slice(2).join(" ") || "(empty message)";
const line = `[${new Date().toISOString()}] ${message}`;
console.log(line);
appendFileSync(new URL("../notifications.log", import.meta.url), line + "\n");
