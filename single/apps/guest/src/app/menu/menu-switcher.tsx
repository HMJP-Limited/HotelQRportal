import type { GuestMenuSection, GuestPresentation, LanguageTag } from '@hotelqr/contracts';
import { guestCopy } from '../lib/guest-copy';

export function MenuSwitcher({
  layout,
  sections,
  section,
  language,
  disabled,
  onChange,
}: {
  layout: GuestPresentation['menuSwitcher'];
  sections: GuestMenuSection[];
  section: GuestMenuSection;
  language: LanguageTag;
  disabled: boolean;
  onChange: (section: GuestMenuSection) => void;
}) {
  if (sections.length < 2) return null;
  const copy = guestCopy(language);
  const labels = { food: copy.foodMenu, drinks: copy.drinksMenu };

  if (layout === 'dropdown') {
    return (
      <div className="guest-menu-switcher" data-layout="dropdown">
        <select
          aria-label={copy.chooseMenu}
          value={section}
          disabled={disabled}
          data-menu-section={section}
          onChange={(event) => {
            const selected = sections.find((option) => option === event.target.value);
            if (selected) onChange(selected);
          }}
        >
          {sections.map((option) => (
            <option key={option} value={option}>
              {labels[option]}
            </option>
          ))}
        </select>
      </div>
    );
  }

  return (
    <div className="guest-menu-switcher" role="group" aria-label={copy.chooseMenu}>
      {sections.map((option) => (
        <button
          key={option}
          type="button"
          disabled={disabled}
          data-menu-section={option}
          aria-pressed={section === option}
          onClick={() => onChange(option)}
        >
          {labels[option]}
        </button>
      ))}
    </div>
  );
}
