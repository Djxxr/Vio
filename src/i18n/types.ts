export type UiLocale = 'pl' | 'en';

/** Stored setting: 'auto' follows the system language. */
export type UiLocaleSetting = 'auto' | UiLocale;

export type Dict = { [key: string]: string | Dict };

export type TParams = Record<string, string | number | boolean | null | undefined>;
