import { motion } from 'framer-motion';
import { Camera, ImagePlus, Loader2, LogOut, Palette, ShieldCheck, User } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { cn } from '../../lib/format';
import { updateMe, uploadProfileImage } from '../../lib/me';
import { useAuth } from '../../store/auth';
import { toast } from '../../store/toast';
import { Avatar } from '../ui/Avatar';
import { Modal } from '../ui/Modal';
import { ActivityCard } from '../profile/ProfileModal';

const ACCENTS = ['#6fb4ff', '#8fd0ff', '#3ad07a', '#ff7aa8', '#ff8a3d', '#2ec4b6', '#b49cff', '#ff5d50'];
type Tab = 'profile' | 'privacy';

export function SettingsModal({ open, onClose }: { open: boolean; onClose(): void }) {
  const [tab, setTab] = useState<Tab>('profile');
  return (
    <Modal open={open} onClose={onClose} className="sm:max-w-2xl">
      <div className="flex flex-col sm:flex-row">
        <nav className="no-scrollbar flex gap-1 overflow-x-auto border-b border-line p-3 pr-14 sm:w-48 sm:flex-col sm:overflow-visible sm:border-b-0 sm:border-r sm:pr-3">
          {(
            [
              ['profile', 'My profile', 'Profile', User],
              ['privacy', 'Privacy & safety', 'Privacy', ShieldCheck],
            ] as const
          ).map(([id, label, short, Icon]) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              className={cn(
                'relative flex shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-3 py-2.5 text-sm font-medium transition sm:py-2',
                tab === id ? 'text-text' : 'text-muted hover:text-text',
              )}
            >
              {tab === id && (
                <motion.span layoutId="settings-tab" className="absolute inset-0 rounded-xl bg-elevated" />
              )}
              <Icon className="relative h-4 w-4" />
              <span className="relative sm:hidden">{short}</span>
              <span className="relative hidden sm:inline">{label}</span>
            </button>
          ))}
          <LogoutButton />
        </nav>
        <div className="min-w-0 flex-1 p-5">
          {tab === 'profile' ? <ProfileTab /> : <PrivacyTab />}
        </div>
      </div>
    </Modal>
  );
}

function LogoutButton() {
  const logout = useAuth((s) => s.logout);
  return (
    <button
      onClick={() => logout()}
      aria-label="Log out"
      className="flex shrink-0 items-center gap-2 whitespace-nowrap rounded-xl px-3 py-2.5 text-sm font-medium text-dnd transition hover:bg-dnd/10 sm:mt-auto sm:py-2"
    >
      <LogOut className="h-4 w-4" />
      <span className="hidden sm:inline">Log out</span>
    </button>
  );
}

function ProfileTab() {
  const me = useAuth((s) => s.me)!;
  const [displayName, setDisplayName] = useState(me.displayName);
  const [bio, setBio] = useState(me.bio);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState<'avatar' | 'banner' | null>(null);
  const avatarInput = useRef<HTMLInputElement>(null);
  const bannerInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setDisplayName(me.displayName);
    setBio(me.bio);
  }, [me.displayName, me.bio]);

  const dirty = displayName !== me.displayName || bio !== me.bio;

  async function upload(kind: 'avatar' | 'banner', file?: File) {
    if (!file) return;
    setUploading(kind);
    try {
      await uploadProfileImage(kind, file);
      toast({ title: kind === 'avatar' ? 'Profile picture updated' : 'Banner updated', tone: 'success' });
    } catch (e) {
      toast({ title: 'Upload failed', body: (e as Error).message, tone: 'error' });
    } finally {
      setUploading(null);
    }
  }

  async function save() {
    setSaving(true);
    try {
      await updateMe({ displayName: displayName.trim() || me.username, bio });
      toast({ title: 'Profile saved', tone: 'success' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      {/* Live preview card */}
      <div className="overflow-hidden rounded-2xl border border-line bg-bg/40">
        <button
          onClick={() => bannerInput.current?.click()}
          className="group relative block h-28 w-full bg-cover bg-center"
          style={{
            backgroundImage: me.bannerUrl
              ? `url(${me.bannerUrl})`
              : `linear-gradient(transparent 44%, rgb(0 0 0 / 0.22) 44% 56%, transparent 56%)`,
          }}
        >
          <span className="absolute inset-0 flex items-center justify-center gap-2 bg-black/50 text-sm font-medium opacity-0 transition group-hover:opacity-100">
            {uploading === 'banner' ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImagePlus className="h-4 w-4" />}
            Change banner
          </span>
        </button>
        <div className="px-4 pb-4">
          <button
            onClick={() => avatarInput.current?.click()}
            className="group relative -mt-10 block rounded-full p-1"
            style={{ background: 'var(--color-panel)' }}
          >
            <Avatar user={me} size={76} />
            <span className="absolute inset-1 flex items-center justify-center rounded-full bg-black/55 opacity-0 transition group-hover:opacity-100">
              {uploading === 'avatar' ? <Loader2 className="h-5 w-5 animate-spin" /> : <Camera className="h-5 w-5" />}
            </span>
          </button>
          <p className="mt-1 text-lg font-bold">{displayName || me.username}</p>
          <p className="text-sm text-muted">@{me.username}</p>
          <div className="mt-3">
            <ActivityCard user={me} />
          </div>
        </div>
      </div>
      <input ref={avatarInput} type="file" accept="image/*" hidden onChange={(e) => upload('avatar', e.target.files?.[0])} />
      <input ref={bannerInput} type="file" accept="image/*" hidden onChange={(e) => upload('banner', e.target.files?.[0])} />

      <label className="mt-5 block text-sm font-semibold text-text/85">Display name</label>
      <input
        value={displayName}
        maxLength={32}
        onChange={(e) => setDisplayName(e.target.value)}
        className="mt-1.5 h-11 w-full rounded-xl border border-line bg-bg/60 px-3 outline-none focus:border-accent"
      />

      <label className="mt-4 block text-sm font-semibold text-text/85">About me</label>
      <textarea
        value={bio}
        maxLength={190}
        rows={3}
        onChange={(e) => setBio(e.target.value)}
        className="mt-1.5 w-full resize-none rounded-xl border border-line bg-bg/60 p-3 outline-none focus:border-accent"
        placeholder="Tell your friends a bit about yourself"
      />
      <p className="text-right text-xs text-muted">{bio.length}/190</p>

      <label className="mt-2 flex items-center gap-1.5 text-sm font-semibold text-text/85">
        <Palette className="h-3.5 w-3.5" /> Profile colour
      </label>
      <div className="mt-2 flex flex-wrap gap-2">
        {ACCENTS.map((c) => (
          <motion.button
            key={c}
            whileTap={{ scale: 0.9 }}
            onClick={() => void updateMe({ accentColor: c })}
            className={cn('h-8 w-8 rounded-full ring-offset-2 ring-offset-panel transition', me.accentColor === c && 'ring-2 ring-white')}
            style={{ background: c }}
            aria-label={c}
          />
        ))}
      </div>

      <motion.button
        initial={false}
        animate={{ opacity: dirty ? 1 : 0.5 }}
        disabled={!dirty || saving}
        onClick={save}
        className="mt-6 flex h-11 w-full items-center justify-center gap-2 btn-neon rounded-xl font-semibold"
      >
        {saving && <Loader2 className="h-4 w-4 animate-spin" />} Save changes
      </motion.button>
      <p className="mt-2 text-center text-xs text-muted">Set your status and activity from the panel at the bottom of the sidebar.</p>
    </div>
  );
}

function PrivacyTab() {
  const items = [
    ['End-to-end encryption', 'Messages and photos are encrypted on your device with keys only you and your friend have. Our servers store only unreadable ciphertext.'],
    ['Your password stays with you', 'Your password unlocks your private key on your device and is never sent to the server. If you forget it, encrypted history cannot be recovered.'],
    ['View-once photos', 'The server releases the photo once, to the recipient only, then permanently deletes it.'],
    ['Screenshot protection', 'Chats are hidden when the app goes to the background or loses focus, screenshot shortcuts are detected and your friend is notified, and photos are watermarked. Browsers cannot fully block screenshots on phones. That needs the native app.'],
    ['Verify your friends', 'Open a friend’s profile and compare the safety number in person to confirm nobody is in the middle.'],
  ];
  return (
    <div className="space-y-3">
      {items.map(([t, d]) => (
        <div key={t} className="rounded-2xl border border-line bg-bg/40 p-4">
          <p className="flex items-center gap-2 font-semibold">
            <ShieldCheck className="h-4 w-4 text-online" /> {t}
          </p>
          <p className="mt-1 text-sm text-muted">{d}</p>
        </div>
      ))}
    </div>
  );
}
