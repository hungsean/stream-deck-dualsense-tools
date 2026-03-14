import streamDeck, {
	action,
	SingletonAction,
	WillAppearEvent,
	WillDisappearEvent,
} from "@elgato/streamdeck";
import { createRequire } from "node:module";

const _require = createRequire(import.meta.url);

const VENDOR_ID = 0x054c; // Sony
const PRODUCT_ID = 0x0ce6; // DualSense

type BatterySettings = {
	title?: string;
};

let batteryLevel: number | null = null;
let hidDevice: any = null;

/**
 * Parse battery level from raw DualSense HID input report.
 * USB report 0x01: battery byte at offset 53
 * BT  report 0x31: battery byte at offset 54
 * Battery byte: bits[3:0] = level (0–10), bits[7:4] = power state
 */
function parseBatteryLevel(data: Buffer): number | null {
	if (!data || data.length === 0) return null;

	const reportId = data[0];
	streamDeck.logger.debug(`HID data: reportId=0x${reportId.toString(16)} length=${data.length} full=${data.toString("hex")}`);

	let offset: number;

	if (reportId === 0x01 && data.length > 53) {
		offset = 53;
	} else if (reportId === 0x31 && data.length > 54) {
		offset = 54;
	} else {
		return null;
	}

	const raw = data[offset];
	const level = raw & 0x0f;
	streamDeck.logger.debug(`battery byte=0x${raw.toString(16)} level=${level}`);
	return Math.min(level * 10, 100);
}

/**
 * Send feature report 0x05 to trigger DualSense BT full-report mode (0x31, 78 bytes).
 * Without this, macOS only forwards the short 0x01 (10-byte) report with no battery info.
 */
function triggerBtFullReportMode(device: any): void {
	try {
		device.getFeatureReport(0x05, 41);
	} catch (_) {
		// ignore — device may not support it
	}
}

function connectDevice() {
	if (hidDevice) return;

	try {
		const { HID, devices } = _require("node-hid") as { HID: any; devices: (v: number, p: number) => { path?: string }[] };
		const controllers = devices(VENDOR_ID, PRODUCT_ID);
		streamDeck.logger.debug("controllers: ", controllers)
		const gamepad = controllers.find((d: any) => d.usagePage === 0x01 && d.usage === 0x05);
		streamDeck.logger.debug("gamepad: ", gamepad)
		if (!gamepad?.path) {
			streamDeck.logger.debug("DualSense gamepad interface not found");
			return;
		}

		const device = new HID(gamepad.path);
		device.on("data", (data: Buffer) => {
			if (data.length <= 10) {
				// BT short report — trigger full-report mode to get 0x31 (78-byte) reports
				triggerBtFullReportMode(device);
				return;
			}
			const level = parseBatteryLevel(data);
			if (level !== null) batteryLevel = level;
		});
		device.on("error", (err: Error) => {
			streamDeck.logger.error("DualSense HID error", err);
			hidDevice = null;
			batteryLevel = null;
		});

		hidDevice = device;
		streamDeck.logger.info("DualSense connected");
	} catch (e) {
		streamDeck.logger.error("Failed to connect DualSense", e);
		hidDevice = null;
	}
}

// Reconnect every 5s if disconnected
setInterval(() => {
	if (!hidDevice) connectDevice();
}, 5000);

@action({ UUID: "dev.senen.dualsense-tools.battery" })
export class DualSenseBattery extends SingletonAction<BatterySettings> {
	private readonly timers = new Map<string, NodeJS.Timeout>();

	override async onWillAppear(ev: WillAppearEvent<BatterySettings>): Promise<void> {
		connectDevice();
		await this.updateDisplay(ev.action);
		const timer = setInterval(() => this.updateDisplay(ev.action), 30_000);
		this.timers.set(ev.action.id, timer);
	}

	override onWillDisappear(ev: WillDisappearEvent<BatterySettings>): void {
		const timer = this.timers.get(ev.action.id);
		if (timer) {
			clearInterval(timer);
			this.timers.delete(ev.action.id);
		}
	}

	private async updateDisplay(action: any): Promise<void> {
		const settings = (await action.getSettings()) as BatterySettings;
		const title = settings.title?.trim() ?? "";
		const batteryText = batteryLevel !== null ? `${batteryLevel}%` : "null";
		const displayTitle = title ? `${title}\n${batteryText}` : batteryText;
		await action.setTitle(displayTitle);
	}
}
