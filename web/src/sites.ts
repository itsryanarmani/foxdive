// The three made-up sites. build.mjs inlines the HTML files as strings, so the
// demo needs no server and opens from file://.
import tickets from "../sites/tickets.html";
import flights from "../sites/flights.html";
import mail from "../sites/mail.html";
import type { Site } from "./frame.js";

export const SITES: Site[] = [
  { id: "tickets", host: "tickets.example", path: "/harbor-lights", title: "Larkspur Live", html: tickets, favicon: "♪" },
  { id: "flights", host: "skylark-air.example", path: "/book/passengers", title: "Skylark Air", html: flights, favicon: "✈" },
  { id: "mail", host: "mail.example", path: "/inbox", title: "Pebble Mail", html: mail, favicon: "✉" },
];
