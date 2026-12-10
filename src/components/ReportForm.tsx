import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ImagePlus,
  Lock,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { api, ApiError } from '../lib/api';
import {
  CAMPUS_LOCATIONS,
  ITEM_CATEGORIES,
  type MatchRecord,
  type PublicUser,
  type Report,
  type ReportType,
} from '../types';

interface ReportFormProps {
  currentUser: PublicUser | null;
  defaultType?: ReportType;
  onRequireAuth: () => void;
  onReportCreated: (report: Report, matches: MatchRecord[]) => void;
  onOpenMatch: (matchId: string) => void;
}

const MAX_FILE_BYTES = 4 * 1024 * 1024;
const ALLOWED_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);

export const ReportForm: React.FC<ReportFormProps> = ({
  currentUser,
  defaultType = 'lost',
  onRequireAuth,
  onReportCreated,
  onOpenMatch,
}) => {
  const [type, setType] = useState<ReportType>(defaultType);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<string>(ITEM_CATEGORIES[0]);
  const [location, setLocation] = useState<string>(CAMPUS_LOCATIONS[0]);
  const [eventDate, setEventDate] = useState<string>(
    new Date().toISOString().slice(0, 10)
  );
  const [description, setDescription] = useState('');
  const [distinctiveFeatures, setDistinctiveFeatures] = useState('');
  const [contactInfo, setContactInfo] = useState(
    currentUser?.email ? `${currentUser.email}` : ''
  );
  const [verificationQuestion, setVerificationQuestion] = useState('');
  const [verificationAnswer, setVerificationAnswer] = useState('');
  const [imageDataUrl, setImageDataUrl] = useState<string | null>(null);
  const [imageName, setImageName] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successResult, setSuccessResult] = useState<{
    report: Report;
    matches: MatchRecord[];
  } | null>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setError(null);
    const file = e.target.files?.[0];
    if (!file) return;

    if (!ALLOWED_MIMES.has(file.type)) {
      setError('Unsupported file format. Please upload a PNG, JPEG, or WebP photo.');
      e.target.value = '';
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setError('Image exceeds the 4 MB maximum file size limit.');
      e.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setImageDataUrl(reader.result);
        setImageName(file.name);
      }
    };
    reader.onerror = () => {
      setError('Failed to read the selected image file.');
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) {
      onRequireAuth();
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      const res = await api.createReport({
        type,
        title,
        description,
        category,
        location,
        eventDate,
        imageDataUrl,
        distinctiveFeatures,
        verificationQuestion,
        verificationAnswer,
        contactInfo,
      });
      setSuccessResult({ report: res.report, matches: res.matchesCreated });
      onReportCreated(res.report, res.matchesCreated);
      setTitle('');
      setDescription('');
      setDistinctiveFeatures('');
      setVerificationQuestion('');
      setVerificationAnswer('');
      setImageDataUrl(null);
      setImageName(null);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Could not submit report. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-100">
            Submit Lost or Found Report
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Reports are persisted to the campus database and immediately evaluated against open opposite-type cases.
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-slate-800 bg-[#0E172A] p-1 self-start">
          <button
            type="button"
            onClick={() => setType('lost')}
            className={`rounded-md px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              type === 'lost'
                ? 'bg-cyan-500 text-slate-950'
                : 'text-slate-300 hover:text-slate-100'
            }`}
          >
            Lost Item
          </button>
          <button
            type="button"
            onClick={() => setType('found')}
            className={`rounded-md px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              type === 'found'
                ? 'bg-cyan-500 text-slate-950'
                : 'text-slate-300 hover:text-slate-100'
            }`}
          >
            Found Item
          </button>
        </div>
      </div>

      {successResult && (
        <div className="rounded-xl border border-emerald-500/40 bg-[#0E172A] p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-400" />
              <div>
                <h2 className="font-display text-base font-semibold text-slate-100">
                  Report Saved: {successResult.report.title}
                </h2>
                <p className="mt-1 text-sm text-slate-300">
                  {successResult.matches.length > 0
                    ? `Matching engine identified ${successResult.matches.length} potential match(es) requiring verification.`
                    : 'Report is now active in the campus registry. You will receive an in-app notification if a matching item is logged.'}
                </p>
              </div>
            </div>

            {successResult.matches.length > 0 && (
              <button
                type="button"
                onClick={() => onOpenMatch(successResult.matches[0].id)}
                className="inline-flex items-center gap-2 rounded-lg bg-cyan-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 whitespace-nowrap shrink-0"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>
                  Inspect Top Match ({successResult.matches[0].score}/100)
                </span>
              </button>
            )}
          </div>
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="rounded-xl border border-slate-800/90 bg-[#0E172A] p-6 space-y-6"
      >
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              {type === 'lost' ? 'Lost Item Name *' : 'Found Item Name *'}
            </label>
            <input
              type="text"
              required
              minLength={3}
              maxLength={120}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={
                type === 'lost'
                  ? 'e.g., Cobalt Blue Insulated Water Bottle'
                  : 'e.g., Woven Navy University Lanyard with Brass Key'
              }
              className="w-full rounded-lg border border-slate-700/80 bg-[#070D1A] px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Category *
            </label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full rounded-lg border border-slate-700/80 bg-[#070D1A] px-3.5 py-2.5 text-sm text-slate-100 focus:border-cyan-400 focus:outline-none"
            >
              {ITEM_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Campus Location *
            </label>
            <select
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              className="w-full rounded-lg border border-slate-700/80 bg-[#070D1A] px-3.5 py-2.5 text-sm text-slate-100 focus:border-cyan-400 focus:outline-none"
            >
              {CAMPUS_LOCATIONS.map((loc) => (
                <option key={loc} value={loc}>
                  {loc}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              {type === 'lost' ? 'Date Lost *' : 'Date Found *'}
            </label>
            <input
              type="date"
              required
              value={eventDate}
              onChange={(e) => setEventDate(e.target.value)}
              className="w-full rounded-lg border border-slate-700/80 bg-[#070D1A] px-3.5 py-2.5 text-sm text-slate-100 font-mono-num focus:border-cyan-400 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Protected Contact Information *
            </label>
            <input
              type="text"
              required
              minLength={4}
              value={contactInfo}
              onChange={(e) => setContactInfo(e.target.value)}
              placeholder="Campus email or phone (hidden from public feed)"
              className="w-full rounded-lg border border-slate-700/80 bg-[#070D1A] px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
            />
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Detailed Public Description *
            </label>
            <textarea
              required
              minLength={10}
              maxLength={2000}
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe brand, color, approximate size, and where inside the building it was last seen or found. Avoid posting secret verification details here."
              className="w-full rounded-lg border border-slate-700/80 bg-[#070D1A] px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
            />
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Distinctive Characteristics
            </label>
            <input
              type="text"
              value={distinctiveFeatures}
              onChange={(e) => setDistinctiveFeatures(e.target.value)}
              placeholder="e.g., Silver carabiner clip, scuffed lower corner, mountain sticker"
              className="w-full rounded-lg border border-slate-700/80 bg-[#070D1A] px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
            />
          </div>
        </div>

        <div className="border-t border-slate-800/80 pt-5 space-y-4">
          <div className="flex items-start gap-2.5">
            <Lock className="mt-0.5 h-4 w-4 shrink-0 text-cyan-400" />
            <div>
              <h3 className="text-sm font-semibold text-slate-100">
                Private Ownership Verification
              </h3>
              <p className="text-xs text-slate-400">
                The verification prompt is shown to claimants; the expected answer below stays strictly private on the server for admin review.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Verification Question *
              </label>
              <input
                type="text"
                required
                minLength={6}
                value={verificationQuestion}
                onChange={(e) => setVerificationQuestion(e.target.value)}
                placeholder="e.g., What initials are etched on the bottom rim?"
                className="w-full rounded-lg border border-slate-700/80 bg-[#070D1A] px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                Private Expected Answer *
              </label>
              <input
                type="text"
                required
                minLength={2}
                value={verificationAnswer}
                onChange={(e) => setVerificationAnswer(e.target.value)}
                placeholder="Stored privately for admin comparison"
                className="w-full rounded-lg border border-slate-700/80 bg-[#070D1A] px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-cyan-400 focus:outline-none"
              />
            </div>
          </div>
        </div>

        <div className="border-t border-slate-800/80 pt-5">
          <label className="block text-xs font-medium text-slate-300 mb-2">
            Item Photograph (PNG, JPEG, WebP · Max 4 MB)
          </label>
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-700 bg-[#070D1A] px-4 py-2.5 text-xs font-medium text-slate-200 hover:border-cyan-400/70 hover:text-cyan-200 whitespace-nowrap shrink-0">
              <ImagePlus className="h-4 w-4 text-cyan-400" />
              <span>{imageDataUrl ? 'Replace Photo' : 'Upload Photo'}</span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleFileChange}
                className="sr-only"
              />
            </label>

            {imageDataUrl ? (
              <div className="flex items-center gap-3">
                <img
                  src={imageDataUrl}
                  alt="Uploaded preview"
                  className="h-16 w-20 rounded-lg border border-slate-700 object-cover"
                />
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium text-slate-200 max-w-[200px]">
                    {imageName || 'Selected image'}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setImageDataUrl(null);
                      setImageName(null);
                    }}
                    className="mt-1 inline-flex items-center gap-1 text-xs text-rose-300 hover:text-rose-200"
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>Remove</span>
                  </button>
                </div>
              </div>
            ) : (
              <span className="text-xs text-slate-400">
                Optional, but attaching a clear photo enables multimodal AI visual comparison.
              </span>
            )}
          </div>
        </div>

        {error && (
          <div className="flex items-start gap-2 rounded-lg border border-rose-500/40 bg-rose-950/30 px-4 py-3 text-xs text-rose-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-800/80 pt-5">
          <p className="text-xs text-slate-400">
            Contact details and verification answers are protected from public view.
          </p>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-2 rounded-lg bg-cyan-500 px-5 py-2.5 text-sm font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Sparkles className="h-4 w-4" />
            <span>
              {submitting
                ? 'Saving & Running AI Match...'
                : `Submit ${type === 'lost' ? 'Lost' : 'Found'} Report`}
            </span>
          </button>
        </div>
      </form>
    </div>
  );
};
