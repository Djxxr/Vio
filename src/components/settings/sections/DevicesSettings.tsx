import { useEffect, useRef, useState } from 'react';
import { useT } from '../../../i18n';
import { Select } from '../../ui/Select';
import { Row, SettingsGroup } from '../SettingsControls';

type Kind = 'audio' | 'video';
type Chosen = Record<Kind, string>;
const KINDS = { audio: 'audioinput', video: 'videoinput' } as const;

/** Windows lists the same microphone again as the default and the communications one. */
const isAlias = (d: MediaDeviceInfo) => d.deviceId === 'default' || d.deviceId === 'communications';

async function listDevices() {
  const all = await navigator.mediaDevices.enumerateDevices();
  const names = (kind: Kind) => [
    ...new Set(
      all.filter((d) => d.kind === KINDS[kind] && !isAlias(d) && d.label).map((d) => d.label),
    ),
  ];
  return { all, audio: names('audio'), video: names('video') };
}

/** The picture and the sound go nowhere; both devices are let go when the test ends. */
function Test({ chosen }: { chosen: Chosen }) {
  const t = useT();
  const picture = useRef<HTMLVideoElement>(null);
  const level = useRef<HTMLElement>(null);
  const [missing, setMissing] = useState<Kind[]>([]);

  useEffect(() => {
    let over = false;
    let frame = 0;
    const streams: MediaStream[] = [];
    const sound = new AudioContext();

    const open = async (kind: Kind) => {
      const { all } = await listDevices();
      const id = all.find((d) => d.kind === KINDS[kind] && d.label === chosen[kind])?.deviceId;
      const stream = await navigator.mediaDevices.getUserMedia({
        [kind]: id ? { deviceId: { exact: id } } : true,
      });
      if (over) stream.getTracks().forEach((x) => x.stop());
      else streams.push(stream);
      return over ? null : stream;
    };
    const failed = (kind: Kind) => () => {
      if (!over) setMissing((m) => [...m, kind]);
    };

    void open('video').then((stream) => {
      if (stream && picture.current) picture.current.srcObject = stream;
    }, failed('video'));
    void open('audio').then((stream) => {
      if (!stream) return;
      const meter = sound.createAnalyser();
      sound.createMediaStreamSource(stream).connect(meter);
      const wave = new Float32Array(meter.fftSize);
      const draw = () => {
        meter.getFloatTimeDomainData(wave);
        const loud = Math.min(1, Math.sqrt(wave.reduce((s, v) => s + v * v, 0) / wave.length) * 5);
        if (level.current) level.current.style.transform = `scaleX(${loud})`;
        frame = requestAnimationFrame(draw);
      };
      draw();
    }, failed('audio'));

    return () => {
      over = true;
      cancelAnimationFrame(frame);
      streams.forEach((s) => s.getTracks().forEach((x) => x.stop()));
      void sound.close();
    };
  }, [chosen]);

  return (
    <div className="dev-test">
      {missing.includes('video') ? (
        <p className="snote">{t('devices.noVideo')}</p>
      ) : (
        <video ref={picture} autoPlay muted playsInline />
      )}
      {missing.includes('audio') ? (
        <p className="snote">{t('devices.noAudio')}</p>
      ) : (
        <div className="dev-level">
          <span>{t('devices.speak')}</span>
          <div>
            <i ref={level} />
          </div>
        </div>
      )}
    </div>
  );
}

export function DevicesSettings() {
  const t = useT();
  const [names, setNames] = useState<Record<Kind, string[]>>({ audio: [], video: [] });
  const [chosen, setChosen] = useState<Chosen>({ audio: '', video: '' });
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    const refresh = () => void listDevices().then(setNames, () => {});
    refresh();
    void window.shell?.mediaDevicesGet?.().then((x) => x && setChosen(x));
    navigator.mediaDevices.addEventListener('devicechange', refresh);
    return () => navigator.mediaDevices.removeEventListener('devicechange', refresh);
  }, []);

  const choose = (kind: Kind, name: string) => {
    const next = { ...chosen, [kind]: name };
    setChosen(next);
    void window.shell?.mediaDevicesSet?.(next);
  };
  const options = (kind: Kind) => [
    { value: '', label: t('devices.system') },
    ...names[kind].map((name) => ({ value: name, label: name })),
    ...(chosen[kind] && !names[kind].includes(chosen[kind])
      ? [{ value: chosen[kind], label: t('devices.unplugged', { name: chosen[kind] }) }]
      : []),
  ];

  return (
    <SettingsGroup title={t('devices.title')}>
      {(['audio', 'video'] as const).map((kind) => (
        <Row key={kind} label={t(`devices.${kind}`)}>
          <Select
            aria-label={t(`devices.${kind}`)}
            value={chosen[kind]}
            onChange={(v) => choose(kind, v)}
            options={options(kind)}
          />
        </Row>
      ))}
      <Row label={t('devices.check')} desc={t('devices.hint')}>
        <button type="button" className="sbtn" onClick={() => setTesting((x) => !x)}>
          {testing ? t('devices.stop') : t('devices.start')}
        </button>
      </Row>
      {testing && <Test chosen={chosen} />}
    </SettingsGroup>
  );
}
