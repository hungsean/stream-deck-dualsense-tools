import streamDeck, {
	action,
	SingletonAction,
	WillAppearEvent,
	WillDisappearEvent,
	SendToPluginEvent,
} from "@elgato/streamdeck";
import { exec } from "node:child_process";
import { promisify } from "node:util";

const execAsync = promisify(exec);

type BatterySettings = {
	title?: string;
	deviceIndex?: number;
};

type DualSenseDevice = {
	name: string;
	battery: number | null;
};

async function getDualSenseDevices(): Promise<DualSenseDevice[]> {
	if (process.platform !== "darwin") return [];
	try {
		const { stdout } = await execAsync(
			"ioreg -r -c AppleDeviceManagementHIDEventService -d 5 2>/dev/null"
		);

		const devices: DualSenseDevice[] = [];
		const deviceBlocks = stdout.split(/(?=\+-o)/);

		for (const block of deviceBlocks) {
			streamDeck.logger.debug("[getDualSenseDevices] block: ", JSON.stringify(block));
			if (!block.toLowerCase().includes("dualsense")) continue;
			streamDeck.logger.debug("[getDualSenseDevices] dualsense: exist!")

			const batteryMatch = block.match(/"BatteryPercent"\s*=\s*(\d+)/);
			const nameMatch = block.match(/"Product"\s*=\s*"([^"]+)"/);

			devices.push({
				name: nameMatch ? nameMatch[1] : "DualSense",
				battery: batteryMatch ? Number.parseInt(batteryMatch[1]) : null,
			});
		}

		return devices;
	} catch {
		return [];
	}
}

@action({ UUID: "dev.senen.dualsense-tools.battery" })
export class DualSenseBattery extends SingletonAction<BatterySettings> {
	private readonly timers = new Map<string, NodeJS.Timeout>();

	override async onWillAppear(ev: WillAppearEvent<BatterySettings>): Promise<void> {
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

	override async onSendToPlugin(
		ev: SendToPluginEvent<{ event: string }, BatterySettings>
	): Promise<void> {
		if (ev.payload.event === "getDevices") {
			const devices = await getDualSenseDevices();
			if ("sendToPropertyInspector" in ev.action) {
				await (ev.action as any).sendToPropertyInspector({ devices });
			}
		}
	}

	private async updateDisplay(action: any): Promise<void> {
		streamDeck.logger.info("=== updateDisplay called ===");
		const settings = (await action.getSettings()) as BatterySettings;
		const deviceIndex = settings.deviceIndex ?? 0;
		const title = settings.title?.trim() ?? "";

		const devices = await getDualSenseDevices();
		const device = devices[deviceIndex];

		let batteryText: string;
		if (!device) {
			batteryText = "--";
		} else if (device.battery === null) {
			batteryText = "N/A";
		} else {
			batteryText = `${device.battery}%`;
		}

		const displayTitle = title ? `${title}\n${batteryText}` : batteryText;
		await action.setTitle(displayTitle);
	}
}
