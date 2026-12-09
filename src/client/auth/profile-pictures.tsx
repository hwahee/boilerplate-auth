/**
 * The account page's profile pictures: the member's own, shown by every
 * service without one of its own, and each joined service's.
 *
 * Every slot offers the default pictures (@shared/domain/avatar-presets) and
 * an upload; a service's slot can also go back to the member's own picture.
 * A service sends the member here with `?service={id}` to open its slot.
 */
import { AVATAR_PRESETS, avatarPresetPath } from '@shared/domain/avatar-presets';
import type { ProfilePicture } from '@shared/domain/user';
import { ImageUp, Images, Undo2 } from 'lucide-react';
import { useId, useState, type ChangeEvent } from 'react';
import { useSearchParams } from 'react-router';

import { ApiRequestError } from '../api/http';
import {
  useClearServicePicture,
  useProfilePictures,
  useSetPicture,
  useUploadFile,
} from '../api/queries';
import { useI18n } from '../i18n/locale-context';
import { TESTID } from '../testing/testids';
import { Alert } from '../ui/alert';
import { Button } from '../ui/button';
import { Spinner } from '../ui/spinner';

/** The slot for the member's own picture; every other slot is a service id. */
const OWN = 'default';

/** Image types the server shows in place (@shared/domain/file). */
const IMAGE_TYPES = 'image/png,image/jpeg,image/gif,image/webp,image/avif';

export function ProfilePictures() {
  const { t } = useI18n();
  const [searchParams] = useSearchParams();
  const pictures = useProfilePictures();
  const setPicture = useSetPicture();
  const clearPicture = useClearServicePicture();
  const uploadFile = useUploadFile('profile-pictures');
  const [open, setOpen] = useState<string | null>(searchParams.get('service'));

  const busy = setPicture.isPending || clearPicture.isPending || uploadFile.isPending;
  const failure = setPicture.error ?? clearPicture.error ?? uploadFile.error;

  const reset = () => {
    setPicture.reset();
    clearPicture.reset();
    uploadFile.reset();
  };
  const serviceOf = (slot: string) => (slot === OWN ? {} : { service: slot });

  const pickPreset = (slot: string, preset: (typeof AVATAR_PRESETS)[number]) => {
    reset();
    setPicture.mutate({ ...serviceOf(slot), preset }, { onSuccess: () => setOpen(null) });
  };
  const upload = (slot: string, file: File) => {
    reset();
    uploadFile.mutate(file, {
      onSuccess: (stored) => {
        setPicture.mutate(
          { ...serviceOf(slot), fileId: stored.id },
          { onSuccess: () => setOpen(null) },
        );
      },
    });
  };
  const restoreOwn = (service: string) => {
    reset();
    clearPicture.mutate(service);
  };

  if (pictures.isPending) return <Spinner size="sm" />;
  if (!pictures.data) return null;

  const slots: { id: string; label: string; picture: ProfilePicture | null }[] = [
    { id: OWN, label: t('auth.picture.own'), picture: pictures.data.default },
    ...pictures.data.services.map((service) => ({
      id: service.id,
      label: service.id,
      picture: service.picture,
    })),
  ];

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

      <ul className="auth-pictures__list">
        {slots.map((slot) => (
          <PictureSlot
            key={slot.id}
            slot={slot.id}
            label={slot.label}
            picture={slot.picture ?? pictures.data.default}
            usesOwn={slot.id !== OWN && slot.picture === null}
            open={open === slot.id}
            busy={busy}
            onToggle={() => setOpen(open === slot.id ? null : slot.id)}
            onPreset={(preset) => pickPreset(slot.id, preset)}
            onUpload={(file) => upload(slot.id, file)}
            onUseOwn={() => restoreOwn(slot.id)}
          />
        ))}
      </ul>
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

interface PictureSlotProps {
  slot: string;
  label: string;
  /** What the slot shows: its own picture, or the member's for a service without one. */
  picture: ProfilePicture;
  /** A service slot without a picture of its own. */
  usesOwn: boolean;
  open: boolean;
  busy: boolean;
  onToggle: () => void;
  onPreset: (preset: (typeof AVATAR_PRESETS)[number]) => void;
  onUpload: (file: File) => void;
  onUseOwn: () => void;
}

function PictureSlot(props: PictureSlotProps) {
  const { t } = useI18n();
  const inputId = useId();
  const gridId = useId();
  const { slot, label, picture, usesOwn, open, busy } = props;
  // A service on the member's own picture has not picked any default picture itself.
  const current = !usesOwn && 'preset' in picture ? picture.preset : null;

  const pick = (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.target;
    const file = input.files?.[0];
    // Cleared so picking the same file again is a change again.
    input.value = '';
    if (file) props.onUpload(file);
  };

  return (
    <li className="auth-picture" data-testid={TESTID.account.picture(slot)}>
      <div className="auth-picture__row">
        {/* Decorative: the label beside it says whose picture it is. */}
        <img className="auth-avatar auth-avatar--md" src={picture.url} alt="" />
        <div className="auth-picture__text">
          <p className="auth-picture__label">{label}</p>
          <p className="auth-picture__hint">
            {slot === OWN
              ? t('auth.picture.ownHint')
              : usesOwn
                ? t('auth.picture.usesOwn')
                : t('auth.picture.serviceOwn')}
          </p>
        </div>
      </div>

      <div className="auth-picture__actions">
        <Button
          variant="secondary"
          aria-expanded={open}
          aria-controls={gridId}
          onClick={props.onToggle}
          disabled={busy}
          testId={TESTID.account.pickPreset(slot)}
        >
          <Images aria-hidden size="1em" />
          {t('auth.picture.pickPreset')}
        </Button>
        {/* The input takes focus and the label beside it shows it (main.css). */}
        <input
          id={inputId}
          className="visually-hidden auth-picture__file"
          type="file"
          accept={IMAGE_TYPES}
          onChange={pick}
          disabled={busy}
          data-testid={TESTID.account.uploadInput(slot)}
        />
        <label
          className="btn btn--secondary"
          htmlFor={inputId}
          aria-disabled={busy}
          data-testid={TESTID.account.upload(slot)}
        >
          <ImageUp aria-hidden size="1em" />
          {t('auth.picture.upload')}
        </label>
        {slot !== OWN && !usesOwn && (
          <Button
            variant="ghost"
            onClick={props.onUseOwn}
            disabled={busy}
            testId={TESTID.account.useOwn(slot)}
          >
            <Undo2 aria-hidden size="1em" />
            {t('auth.picture.useOwn')}
          </Button>
        )}
      </div>

      {open && (
        <ul id={gridId} className="auth-picture__grid" aria-label={t('auth.picture.presets')}>
          {AVATAR_PRESETS.map((preset) => (
            <li key={preset}>
              <button
                type="button"
                className="auth-picture__preset"
                onClick={() => props.onPreset(preset)}
                disabled={busy}
                aria-pressed={preset === current}
                aria-label={preset.replaceAll('-', ' ')}
                data-testid={TESTID.account.preset(slot, preset)}
              >
                <img src={avatarPresetPath(preset)} alt="" loading="lazy" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
