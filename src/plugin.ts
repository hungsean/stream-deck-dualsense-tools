import streamDeck from "@elgato/streamdeck";

import { DualSenseBattery } from "./actions/dualsense-battery";
import { IncrementCounter } from "./actions/increment-counter";

// We can enable "trace" logging so that all messages between the Stream Deck, and the plugin are recorded. When storing sensitive information
streamDeck.logger.setLevel("trace");

// Register actions.
streamDeck.actions.registerAction(new DualSenseBattery());
streamDeck.actions.registerAction(new IncrementCounter());

// Finally, connect to the Stream Deck.
streamDeck.connect();
