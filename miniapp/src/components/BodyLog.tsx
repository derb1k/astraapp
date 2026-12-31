import { useState } from 'react';
import { bodyParts, type BodyPart } from '../../server/src/shared/types';
import { useStore } from '../lib/store';
import { useLocale } from '../lib/locale';
import { Sheet } from './Tracking';
import { Icon } from './Icon';

export function BodyLog({ today }: { today: string }) {
  const { records, record } = useStore();
  const { t, dateLabel, number } = useLocale();
  const [show, setShow] = useState(false);
  const [part, setPart] = useState<BodyPart>('waist');
  const [error, setError] = useState(false);
  const labels = {
    waist: t('Талия', 'Waist'),
    hips: t('Бёдра', 'Hips'),
    chest: t('Грудь', 'Chest'),
    arm: t('Рука', 'Arm'),
    thigh: t('Бедро', 'Thigh'),
  };
  const unit = t('см', 'cm');
  const items = records.body
    .filter((b) => b.part === part)
    .sort((a, b) => a.date.localeCompare(b.date))
    .reverse();
  const latest = items[0],
    previous = items[1];
  const delta = previous ? latest.cm - previous.cm : 0;
  const failure = <p role="alert">{t('Не удалось сохранить замер.', 'Could not save reading.')}</p>;
  return (
    <section className="card body-log">
      <div className="line">
        <h2>{t('Замеры тела', 'Body measurements')}</h2>
        <button className="link" onClick={() => setShow(true)}>
          <Icon name="plus" size={18} />
          {t('Добавить', 'Add')}
        </button>
      </div>
      <div className="chips">
        {bodyParts.map((k) => (
          <button key={k} className="chip" aria-pressed={k === part} onClick={() => setPart(k)}>
            {labels[k]}
          </button>
        ))}
      </div>
      {latest ? (
        <>
          <div className="average">
            {number(latest.cm)} {unit}
          </div>
          {previous && (
            <small>
              {t('С прошлого замера', 'Since last reading')} · {delta > 0 ? '+' : ''}
              {number(delta)} {unit}
            </small>
          )}
          {items.map((i) => (
            <div key={i.id} className="item">
              <span>
                {dateLabel(new Date(i.date + 'T12:00:00'), { day: 'numeric', month: 'short', year: 'numeric' })}
              </span>
              <strong>
                {number(i.cm)} {unit}
              </strong>
              <button
                className="circle"
                aria-label={t('Удалить обхват', 'Delete circumference')}
                onClick={() => {
                  if (window.confirm(t('Удалить замер?', 'Remove reading?')))
                    setError(!record({ collection: 'body', value: i.id }));
                }}
              >
                <Icon name="close" size={16} />
              </button>
            </div>
          ))}
        </>
      ) : (
        <p>
          {t(
            'Запиши обхват в сантиметрах, чтобы отслеживать изменения.',
            'Log a circumference in centimetres to see your progress.',
          )}
        </p>
      )}
      {error && !show && failure}
      {show && (
        <Sheet title={t('Записать замеры', 'Log measurements')} close={() => setShow(false)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              const values = bodyParts.filter((k) => data.get(k));
              if (
                !values.length ||
                !record(
                  ...values.map((k) => ({
                    collection: 'body' as const,
                    value: {
                      id: crypto.randomUUID(),
                      date: String(data.get('date')),
                      part: k,
                      cm: Number(data.get(k)),
                    },
                  })),
                )
              )
                return setError(true);
              if (!values.includes(part)) setPart(values[0]);
              setError(false);
              setShow(false);
            }}
          >
            <label className="field">
              {t('Дата', 'Date')}
              <input type="date" required min="1900-01-01" max={today} defaultValue={today} name="date" />
            </label>
            <p>{t('Заполни один или несколько замеров.', 'Enter one or more measurements.')}</p>
            <div className="field-row">
              {bodyParts.map((k) => (
                <label key={k} className="field">
                  {labels[k]}, {unit}
                  <input type="number" step={0.1} min={0.1} max={400} name={k} inputMode="decimal" />
                </label>
              ))}
            </div>
            {error && failure}
            <button className="primary">{t('Сохранить замеры', 'Save measurements')}</button>
          </form>
        </Sheet>
      )}
    </section>
  );
}
