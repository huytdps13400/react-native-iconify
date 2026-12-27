/**
 * Icon names your editor suggests, by collection prefix. Empty until
 * `npx @huymobile/react-native-iconify types` adds the collections you use.
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface IconifyIconSets {}

type SuggestedName = {
  [Prefix in keyof IconifyIconSets]: `${Prefix & string}:${IconifyIconSets[Prefix] & string}`;
}[keyof IconifyIconSets];

/** Any icon name is accepted; the known ones are suggested. */
export type IconName = SuggestedName | (string & {});
