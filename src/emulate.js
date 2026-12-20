// Dev only (loaded by main.js with `?emulate`): replaces navigator.xr with Meta's IWER
// emulator, an AR device standing in a synthetic living room, so hit-testing finds a
// real floor. Exposed on window for the Playwright tests to move the device.
import { XRDevice, metaQuest3 } from 'iwer';
import { SyntheticEnvironmentModule } from '@iwer/sem';

const device = new XRDevice(metaQuest3);
device.installRuntime({ forceInstall: true });
device.installSEM(SyntheticEnvironmentModule);
await device.sem.loadDefaultEnvironment('living_room');
window.__xrDevice = device;
