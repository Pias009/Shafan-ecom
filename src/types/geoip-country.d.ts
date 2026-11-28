// Minimal types for geoip-country (offline IP -> country lookup used by /api/geo).
declare module 'geoip-country' {
  interface GeoLookup {
    country: string;
    range?: [number, number];
  }
  const geoip: {
    lookup(ip: string): GeoLookup | null;
  };
  export default geoip;
}
