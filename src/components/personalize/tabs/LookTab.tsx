import { AccentPicker, BackgroundPicker, ModePicker, ThemePicker } from '../../look/pickers';
import { useT } from '../../../i18n';
import { PzSection } from './PzRows';

export function LookTab() {
  const t = useT();
  return (
    <>
      <PzSection title={t('look.theme')}>
        <ModePicker />
        <ThemePicker />
      </PzSection>
      <PzSection title={t('look.background')}>
        <BackgroundPicker />
      </PzSection>
      <PzSection title={t('look.accent')}>
        <AccentPicker />
      </PzSection>
    </>
  );
}
