/**
 * The account page's profile picture: pick one of the default pictures
 * (@shared/domain/avatar-presets) or upload an image. Every service shows the
 * same picture; the identity card above this section shows it here.
 */
import { AVATAR_PRESETS, type AvatarPreset, avatarPresetPath } from '@shared/domain/avatar-presets';
import { ImageUp, Images } from 'lucide-react';
import { useId, useState, type ChangeEvent } from 'react';

import { ApiRequestError } from '../api/http';
import { useSetPicture, useUploadFile } from '../api/queries';
import { useI18n } from '../i18n/locale-context';
import { TESTID } from '../testing/testids';
import { Alert } from '../ui/alert';
import { Button } from '../ui/button';

/** Image types the server shows in place (@shared/domain/file). */
const IMAGE_TYPES = 'image/png,image/jpeg,image/gif,image/webp,image/avif';

interface ProfilePicturesProps {
  /** The member's picture now, to mark it in the list. */
  pictureUrl: string;
}

export function ProfilePictures({ pictureUrl }: ProfilePicturesProps) {
  const { t } = useI18n();
  const inputId = useId();
  const gridId = useId();
  const setPicture = useSetPicture();
  const uploadFile = useUploadFile('profile-pictures');
  const [open, setOpen] = useState(false);

  const busy = setPicture.isPending || uploadFile.isPending;
  const failure = setPicture.error ?? uploadFile.error;

  const reset = () => {
    setPicture.reset();
    uploadFile.reset();
  };
  const pickPreset = (preset: AvatarPreset) => {
    reset();
    setPicture.mutate({ preset }, { onSuccess: () => setOpen(false) });
  };
  const pickFile = (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.target;
    const file = input.files?.[0];
    // Cleared so picking the same file again is a change again.
    input.value = '';
    if (!file) return;
    reset();
    uploadFile.mutate(file, {
      onSuccess: (stored) => {
        setPicture.mutate({ fileId: stored.id }, { onSuccess: () => setOpen(false) });
      },
    });
  };

  return (
    <section
      className="auth-pictures"
      aria-labelledby="pictures-heading"
      data-testid={TESTID.account.pictures}
    >
      <h2 id="pictures-heading" className="auth-pictures__title">
        {t('auth.picture.title')}
      </h2>
      <p className="auth-pictures__description">{t('auth.picture.description')}</p>

      {failure && (
        <Alert tone="error" testId={TESTID.account.pictureError}>
          {failureMessage(failure, t)}
        </Alert>
      )}

      <div className="auth-pictures__actions">
        <Button
          variant="secondary"
          aria-expanded={open}
          aria-controls={gridId}
          onClick={() => setOpen(!open)}
          disabled={busy}
          testId={TESTID.account.pickPreset}
        >
          <Images aria-hidden size="1em" />
          {t('auth.picture.pickPreset')}
        </Button>
        {/* The input takes focus and the label beside it shows it (main.css). */}
        <input
          id={inputId}
          className="visually-hidden auth-pictures__file"
          type="file"
          accept={IMAGE_TYPES}
          onChange={pickFile}
          disabled={busy}
          data-testid={TESTID.account.uploadInput}
        />
        <label
          className="btn btn--secondary"
          htmlFor={inputId}
          aria-disabled={busy}
          data-testid={TESTID.account.upload}
        >
          <ImageUp aria-hidden size="1em" />
          {t('auth.picture.upload')}
        </label>
      </div>

      {open && (
        <ul id={gridId} className="auth-pictures__grid" aria-label={t('auth.picture.presets')}>
          {AVATAR_PRESETS.map((preset) => (
            <li key={preset}>
              <button
                type="button"
                className="auth-pictures__preset"
                onClick={() => pickPreset(preset)}
                disabled={busy}
                aria-pressed={avatarPresetPath(preset) === pictureUrl}
                aria-label={preset.replaceAll('-', ' ')}
                data-testid={TESTID.account.preset(preset)}
              >
                <img src={avatarPresetPath(preset)} alt="" loading="lazy" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function failureMessage(error: Error, t: ReturnType<typeof useI18n>['t']): string {
  if (error instanceof ApiRequestError) {
    if (error.code === 'VALIDATION_ERROR') return t('auth.picture.notImage');
    if (error.code === 'PAYLOAD_TOO_LARGE') return t('auth.picture.tooLarge');
  }
  return t('auth.picture.failed');
}
