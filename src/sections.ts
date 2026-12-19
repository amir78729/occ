/** Config keys managed by occ. Each map entry `key.<id>` is the source file `<source>/<dir>/<id>.json(c)`. */
export const sections = [{ key: "providers", dir: "providers", def: "Config.ProviderEncoded" }] as const;

export const providersSection = sections[0];
