// Only for isolated legacy transport/engine fixtures with no authority wire.
// Shipped-app qualification exercises the real router against synthetic providers.
export const legacyRoute = Object.freeze({
  open: async () => ({state:'legacy'}),
  selected: () => false,
  usesGeneration: () => false,
  hasAuthority: async () => false,
  requireLegacy: async () => true
});
