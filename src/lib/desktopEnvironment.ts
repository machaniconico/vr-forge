import { createContext } from 'react'
import type { OpenXrRuntime, SystemTelemetry } from './tauriBridge'

export interface DesktopEnvironment {
  runtime?: OpenXrRuntime | null
  telemetry?: SystemTelemetry | null
}

export const DesktopEnvironmentContext = createContext<DesktopEnvironment>({})
