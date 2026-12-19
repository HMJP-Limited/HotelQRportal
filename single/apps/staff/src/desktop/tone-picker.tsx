import { tones, toneGroups } from './tones.js';
import type { useStaffOrderSound } from '../lib/use-staff-order-sound.js';
import './tone-picker.css';

export function TonePicker({ sound }: { sound: ReturnType<typeof useStaffOrderSound> }) {
  return (
    <div className="pos-tone">
      <select
        aria-label="Order alert tone"
        value={sound.tone}
        onChange={(e) => sound.save('tone', Number(e.target.value))}
      >
        {toneGroups.map(({ group, from, to }) => (
          <optgroup key={group} label={group}>
            {tones.map(
              ({ label }, index) =>
                index >= from &&
                index < to && (
                  <option key={label} value={index}>
                    {label}
                  </option>
                ),
            )}
          </optgroup>
        ))}
      </select>
      <label>
        <input
          aria-label="Order alert volume"
          type="range"
          min="5"
          max="100"
          step="5"
          value={sound.volume}
          onChange={(e) => sound.save('volume', Number(e.target.value))}
        />
        {sound.volume}%
      </label>
      <button type="button" onClick={() => void sound.test()}>
        Test sound
      </button>
      {sound.temporary && <small role="status">Saved for this session only.</small>}
    </div>
  );
}
