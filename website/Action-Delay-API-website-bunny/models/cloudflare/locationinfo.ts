export interface LocationInfo {
  locationName: string;
  friendlyLocationName: string;
  friendlyRegionName: string;
  region: string;
  provider: string;
  asn: number;
  pathToCf: string;
  cfLatency: number;
  locationLatitude: number;
  locationLongitude: number;
  coloFriendlyLocationName: string;
  coloId: number;
  iata: string;
  lastUpdate: string;
  lastChange: string;
  enabled: boolean;
  coloLatitude: number;
  coloLongitude: number;
  /** Live verdict from the roster health checks, when the API can reach them. */
  roster?: LocationRoster | null;
}

export interface LocationRoster {
  health: 'ok' | 'degraded' | 'down' | string;
  disabled: boolean;
  sinceUtc?: string | null;
  ipv4Up?: boolean | null;
  ipv6Up?: boolean | null;
  producer?: string | null;
}
