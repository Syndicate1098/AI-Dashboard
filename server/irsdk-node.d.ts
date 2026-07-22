// irsdk-node ships no type declarations, and it's an optionalDependency that
// may not even be installed (Windows-only). This is a minimal ambient
// declaration covering just the surface irsdk-reader.ts uses.
declare module "irsdk-node" {
  export interface IracingTelemetrySnapshot {
    [key: string]: unknown;
  }

  export class IRacingSDK {
    static IsSimRunning(): Promise<boolean>;
    constructor(options?: { autoEnableTelemetry?: boolean });
    startSDK(): void;
    waitForData(timeoutMs: number): boolean;
    getTelemetry(): IracingTelemetrySnapshot;
  }
}
