let pending: Promise<string | null> | null = null;
export function requestOwnerStepUp(): Promise<string | null> {
  if (pending) return pending.then(() => requestOwnerStepUp());
  pending = new Promise<string | null>((resolve) => {
    const previous = document.activeElement as HTMLElement;
    const dialog = document.createElement('dialog');
    dialog.className = 'admin-dialog owner-step-up';
    const form = document.createElement('form'),
      title = document.createElement('h2'),
      help = document.createElement('p'),
      label = document.createElement('label'),
      input = document.createElement('input'),
      verify = document.createElement('button'),
      cancel = document.createElement('button');
    title.id = 'owner-step-up-title';
    title.textContent = 'Confirm your identity';
    dialog.setAttribute('aria-labelledby', title.id);
    help.textContent =
      'Enter a fresh authenticator or one-time recovery code to approve this action.';
    label.textContent = 'Authenticator or recovery code';
    input.name = 'code';
    input.autocomplete = 'one-time-code';
    input.required = true;
    input.minLength = 6;
    input.maxLength = 40;
    verify.textContent = 'Verify and continue';
    cancel.type = 'button';
    cancel.textContent = 'Cancel';
    label.append(input);
    form.append(title, help, label, verify, cancel);
    dialog.append(form);
    document.body.append(dialog);
    const finish = (value: string | null) => {
      dialog.close();
      dialog.remove();
      previous?.focus();
      resolve(value);
    };
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      finish(input.value.trim());
    });
    cancel.addEventListener('click', () => finish(null));
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      finish(null);
    });
    dialog.showModal();
    input.focus();
  }).finally(() => {
    pending = null;
  });
  return pending;
}
