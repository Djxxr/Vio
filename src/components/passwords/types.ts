type Shell = NonNullable<Window['shell']>;

export type PwStatus = Awaited<ReturnType<Shell['passwordsStatus']>>;
export type PwPublicEntry = Extract<Awaited<ReturnType<Shell['passwordsList']>>, unknown[]>[number];
