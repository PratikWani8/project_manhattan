import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ArrowLeft, ArrowRight, CheckCircle2, Cpu, AlertCircle } from 'lucide-react';
import { AppLayout } from '../layouts/AppLayout';
import { usePageMeta } from '../hooks/usePageMeta';
import { apiRequest, ApiError } from '../services/api';
import { EventItem } from '../types';
import { formatCurrency } from '../utils/format';
import {
  DocumentAutoFill,
  FieldExtractionBadge,
  type ExtractDocumentResponse,
  type ExtractedFieldResult,
  type FieldDescriptor,
} from '../components/DocumentAutoFill';

const EVENT_CATEGORIES = [
  'College festival',
  'Workshop',
  'Conference',
  'Birthday',
  'Wedding',
  'Corporate event',
  'Concert',
  'Community event',
  'Custom event',
] as const;

const createEventFormSchema = z.object({
  name: z.string().min(2, 'Event name is required (min 2 chars)'),
  category: z.enum(EVENT_CATEGORIES),
  date: z.string().min(4, 'Event date is required'),
  startTime: z.string().regex(/^\d{2}:\d{2}$/, 'Use HH:mm format'),
  endTime: z.string().regex(/^\d{2}:\d{2}$/, 'Use HH:mm format'),
  durationHours: z.number().min(0.5).max(168),
  location: z.string().min(2, 'Location is required'),
  isOutdoor: z.boolean(),
  guestCount: z.number().int().min(1, 'At least 1 guest required'),
  description: z.string().min(10, 'Provide at least 10 characters describing the event'),
  style: z.string().optional(),
  activitiesText: z.string().optional(),
  catering: z.string().optional(),
  venue: z.string().optional(),
  equipmentText: z.string().optional(),
  special: z.string().optional(),
  budget: z.number().min(100, 'Enter a valid total budget'),
  currency: z.string().min(3).max(6),
  budgetPrioritiesText: z.string().optional(),
  emergencyReservePercent: z.number().min(0).max(50),
});

type FormValues = z.infer<typeof createEventFormSchema>;

const STEPS = ['Basic Info', 'Requirements', 'Budget', 'Review & Launch'];

const EVENT_FIELD_SCHEMA: FieldDescriptor[] = [
  { key: 'name', label: 'Event Name', description: 'Official title or name of the event.', type: 'string', rules: 'min 2 characters' },
  { key: 'category', label: 'Category', description: 'Event category matching one of the allowed options.', type: 'enum', options: EVENT_CATEGORIES },
  { key: 'date', label: 'Event Date', description: 'Primary commencement/start date.', type: 'date', rules: 'YYYY-MM-DD' },
  { key: 'startTime', label: 'Start Time', description: 'Event start time in 24-hour HH:mm format.', type: 'time', rules: 'HH:mm' },
  { key: 'endTime', label: 'End Time', description: 'Event end time in 24-hour HH:mm format.', type: 'time', rules: 'HH:mm' },
  { key: 'durationHours', label: 'Duration (Hours)', description: 'Total duration in hours.', type: 'number', min: 0.5, max: 168 },
  { key: 'location', label: 'Location / City', description: 'City, campus, or primary geographic location.', type: 'string', rules: 'min 2 characters' },
  { key: 'isOutdoor', label: 'Outdoor Venue', description: 'Whether the event is outdoors or open-air.', type: 'boolean' },
  { key: 'guestCount', label: 'Estimated Guests', description: 'Expected or maximum number of attendees/participants.', type: 'integer', min: 1 },
  { key: 'style', label: 'Preferred Style', description: 'Theme, tone, or style.', type: 'string' },
  { key: 'description', label: 'Event Description', description: 'Overview describing agenda, audience, goals, and key details.', type: 'text', rules: 'min 10 characters' },
  { key: 'activitiesText', label: 'Activities', description: 'Comma-separated planned sessions or activities.', type: 'list' },
  { key: 'catering', label: 'Catering Requirements', description: 'Food, beverage, or dietary requirements.', type: 'string' },
  { key: 'venue', label: 'Venue Requirements', description: 'Specific hall, breakout room, or accessibility needs.', type: 'string' },
  { key: 'equipmentText', label: 'Equipment Requirements', description: 'Comma-separated AV, stage, lighting, or power equipment.', type: 'list' },
  { key: 'special', label: 'Special Requirements / Constraints', description: 'Permits, curfews, safety clearances, or VIP security.', type: 'string' },
  { key: 'budget', label: 'Total Available Budget', description: 'Total approved or planned budget as a plain number.', type: 'number', min: 100 },
  { key: 'currency', label: 'Currency', description: '3-letter currency code.', type: 'enum', options: ['INR', 'USD', 'EUR', 'GBP'] },
  { key: 'budgetPrioritiesText', label: 'Budget Priorities', description: 'Comma-separated priority spending categories.', type: 'list' },
  { key: 'emergencyReservePercent', label: 'Emergency Reserve Preference (%)', description: 'Percentage reserved for emergencies.', type: 'number', min: 0, max: 50 },
];

export function CreateEventPage() {
  usePageMeta({
    title: 'Create Event · ThreeShots',
    description: 'Create a new event for ThreeShots multi-agent planning.',
    noIndex: true,
  });
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [overwriteManual, setOverwriteManual] = useState(false);
  const [extractedFields, setExtractedFields] = useState<Record<string, ExtractedFieldResult>>({});
  const [preservedFields, setPreservedFields] = useState<Record<string, boolean>>({});

  const defaultDate = new Date(Date.now() + 7 * 86400000).toISOString().split('T')[0];

  const {
    register,
    handleSubmit,
    trigger,
    watch,
    setValue,
    formState: { errors, dirtyFields },
  } = useForm<FormValues>({
    resolver: zodResolver(createEventFormSchema),
    defaultValues: {
      category: 'Conference',
      date: defaultDate,
      startTime: '09:00',
      endTime: '17:00',
      durationHours: 8,
      isOutdoor: false,
      guestCount: 150,
      budget: 150000,
      currency: 'INR',
      emergencyReservePercent: 10,
      budgetPrioritiesText: 'Venue, Catering, Sound and lighting',
    },
  });

  const values = watch();

  const applyFieldValue = (key: keyof FormValues, raw: unknown) => {
    if (raw === null || raw === undefined) return;
    if (key === 'durationHours' || key === 'guestCount' || key === 'budget' || key === 'emergencyReservePercent') {
      const n = Number(raw);
      if (Number.isFinite(n)) setValue(key, n, { shouldValidate: true, shouldDirty: false });
      return;
    }
    if (key === 'isOutdoor') {
      setValue(key, Boolean(raw), { shouldValidate: true, shouldDirty: false });
      return;
    }
    if (key === 'category') {
      const s = String(raw);
      if ((EVENT_CATEGORIES as readonly string[]).includes(s)) {
        setValue(key, s as FormValues['category'], { shouldValidate: true, shouldDirty: false });
      }
      return;
    }
    setValue(key, String(raw) as never, { shouldValidate: true, shouldDirty: false });
  };

  const handleDocumentExtracted = (
    response: ExtractDocumentResponse,
    allowOverwrite: boolean
  ) => {
    const incoming = response.extractedData || {};
    setExtractedFields(incoming);

    const nextPreserved: Record<string, boolean> = {};
    for (const [rawKey, field] of Object.entries(incoming)) {
      if (!field || field.value === null || field.value === undefined) continue;
      const key = rawKey as keyof FormValues;
      const isManuallyEdited = Boolean(dirtyFields[key]);
      if (isManuallyEdited && !allowOverwrite) {
        nextPreserved[rawKey] = true;
        continue;
      }
      applyFieldValue(key, field.value);
    }
    setPreservedFields(nextPreserved);
  };

  const fieldHighlight = (key: keyof FormValues) =>
    extractedFields[key]?.needsReview
      ? 'border-warning/70'
      : extractedFields[key]?.value !== null && extractedFields[key]?.value !== undefined
        ? 'border-success/50'
        : 'border-border';

  const stepFields: Array<Array<keyof FormValues>> = [
    ['name', 'category', 'date', 'startTime', 'endTime', 'durationHours', 'location'],
    ['guestCount', 'description'],
    ['budget', 'currency', 'emergencyReservePercent'],
    [],
  ];

  const handleNext = async () => {
    const valid = await trigger(stepFields[step]);
    if (valid) setStep((s) => Math.min(STEPS.length - 1, s + 1));
  };

  const onSubmit = async (data: FormValues, launchAI: boolean) => {
    setSubmitError(null);
    setSubmitting(true);
    try {
      const payload = {
        name: data.name,
        category: data.category,
        description: data.description,
        date: data.date,
        durationHours: data.durationHours,
        startTime: data.startTime,
        endTime: data.endTime,
        location: data.location,
        isOutdoor: data.isOutdoor,
        guestCount: data.guestCount,
        budget: data.budget,
        currency: data.currency,
        style: data.style || '',
        requirements: {
          activities: (data.activitiesText || '')
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          catering: data.catering || '',
          venue: data.venue || '',
          equipment: (data.equipmentText || '')
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          special: data.special || '',
          budgetPriorities: (data.budgetPrioritiesText || '')
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          emergencyReservePercent: data.emergencyReservePercent,
        },
      };

      const { event } = await apiRequest<{ event: EventItem }>('/api/events', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      if (launchAI) {
        // Trigger AI planning on the event workspace tab immediately or kick off via query param
        navigate(`/events/${event._id}?tab=ai-planning&autorun=1`);
      } else {
        navigate(`/events/${event._id}`);
      }
    } catch (err) {
      setSubmitError(err instanceof ApiError ? err.message : 'Failed to create event');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AppLayout breadcrumbs={[{ label: 'Operations', to: '/dashboard' }, { label: 'Create Event' }]}>
      <div className="mx-auto max-w-3xl">
        <div className="mb-6">
          <h1 className="text-xl font-semibold tracking-tight">Create New Event</h1>
          <p className="mt-1 text-xs text-secondaryText">
            Define operational constraints and submit to Mastermind, Workhorse, and Devil&apos;s
            Advocate.
          </p>
        </div>

        <DocumentAutoFill
          fieldSchema={EVENT_FIELD_SCHEMA}
          overwriteManual={overwriteManual}
          onOverwriteManualChange={setOverwriteManual}
          onExtracted={handleDocumentExtracted}
        />

        {/* Stepper */}
        <div className="mb-6 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {STEPS.map((label, idx) => (
            <button
              key={label}
              type="button"
              aria-current={idx === step ? 'step' : undefined}
              onClick={() => {
                if (idx < step) setStep(idx);
              }}
              className={`rounded border px-3 py-2 text-left text-xs transition-colors ${
                idx === step
                  ? 'border-accent bg-accent/10 text-primaryText'
                  : idx < step
                    ? 'border-success/40 bg-card text-success shadow-card'
                    : 'border-border bg-card text-mutedText shadow-card'
              }`}
            >
              <div className="font-mono text-[10px]">0{idx + 1}</div>
              <div className="mt-0.5 truncate font-medium">{label}</div>
            </button>
          ))}
        </div>

        {submitError && (
          <div
            role="alert"
            aria-live="assertive"
            className="mb-4 flex items-start gap-2 rounded border border-danger/30 bg-danger/10 p-3 text-xs text-danger"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{submitError}</span>
          </div>
        )}

        <form className="rounded-md border border-border bg-card p-6 shadow-card" noValidate>
          {step === 0 && (
            <div className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="ev-name"
                    className="mb-1.5 block text-xs font-medium text-secondaryText"
                  >
                    Event Name
                  </label>
                  <input
                    id="ev-name"
                    aria-invalid={Boolean(errors.name)}
                    {...register('name')}
                    placeholder="Annual Tech Symposium"
                    className={`w-full rounded border bg-inputBg px-3 py-2 text-xs focus:border-accent ${fieldHighlight('name')}`}
                  />
                  {errors.name && (
                    <p role="alert" className="mt-1 text-[11px] text-danger">
                      {errors.name.message}
                    </p>
                  )}
                  <FieldExtractionBadge
                    field={extractedFields.name}
                    preservedManual={preservedFields.name}
                    onApplyValue={(v) => applyFieldValue('name', v)}
                  />
                </div>

                <div>
                  <label
                    htmlFor="ev-category"
                    className="mb-1.5 block text-xs font-medium text-secondaryText"
                  >
                    Category
                  </label>
                  <select
                    id="ev-category"
                    {...register('category')}
                    className={`w-full rounded border bg-inputBg px-3 py-2 text-xs focus:border-accent ${fieldHighlight('category')}`}
                  >
                    {EVENT_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                  <FieldExtractionBadge
                    field={extractedFields.category}
                    preservedManual={preservedFields.category}
                    onApplyValue={(v) => applyFieldValue('category', v)}
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-4">
                <div className="sm:col-span-2">
                  <label
                    htmlFor="ev-date"
                    className="mb-1.5 block text-xs font-medium text-secondaryText"
                  >
                    Event Date
                  </label>
                  <input
                    id="ev-date"
                    type="date"
                    {...register('date')}
                    className={`w-full rounded border bg-inputBg px-3 py-2 text-xs focus:border-accent ${fieldHighlight('date')}`}
                  />
                  <FieldExtractionBadge
                    field={extractedFields.date}
                    preservedManual={preservedFields.date}
                    onApplyValue={(v) => applyFieldValue('date', v)}
                  />
                </div>
                <div>
                  <label
                    htmlFor="ev-start"
                    className="mb-1.5 block text-xs font-medium text-secondaryText"
                  >
                    Start Time
                  </label>
                  <input
                    id="ev-start"
                    type="time"
                    {...register('startTime')}
                    className={`w-full rounded border bg-inputBg px-3 py-2 text-xs focus:border-accent ${fieldHighlight('startTime')}`}
                  />
                  <FieldExtractionBadge
                    field={extractedFields.startTime}
                    preservedManual={preservedFields.startTime}
                    onApplyValue={(v) => applyFieldValue('startTime', v)}
                  />
                </div>
                <div>
                  <label
                    htmlFor="ev-end"
                    className="mb-1.5 block text-xs font-medium text-secondaryText"
                  >
                    End Time
                  </label>
                  <input
                    id="ev-end"
                    type="time"
                    {...register('endTime')}
                    className={`w-full rounded border bg-inputBg px-3 py-2 text-xs focus:border-accent ${fieldHighlight('endTime')}`}
                  />
                  <FieldExtractionBadge
                    field={extractedFields.endTime}
                    preservedManual={preservedFields.endTime}
                    onApplyValue={(v) => applyFieldValue('endTime', v)}
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="ev-location"
                    className="mb-1.5 block text-xs font-medium text-secondaryText"
                  >
                    Location / City
                  </label>
                  <input
                    id="ev-location"
                    aria-invalid={Boolean(errors.location)}
                    {...register('location')}
                    placeholder="Mumbai, India"
                    className={`w-full rounded border bg-inputBg px-3 py-2 text-xs focus:border-accent ${fieldHighlight('location')}`}
                  />
                  {errors.location && (
                    <p role="alert" className="mt-1 text-[11px] text-danger">
                      {errors.location.message}
                    </p>
                  )}
                  <FieldExtractionBadge
                    field={extractedFields.location}
                    preservedManual={preservedFields.location}
                    onApplyValue={(v) => applyFieldValue('location', v)}
                  />
                </div>

                <div>
                  <label
                    htmlFor="ev-duration"
                    className="mb-1.5 block text-xs font-medium text-secondaryText"
                  >
                    Duration (Hours)
                  </label>
                  <input
                    id="ev-duration"
                    type="number"
                    step="0.5"
                    {...register('durationHours', { valueAsNumber: true })}
                    className={`w-full rounded border bg-inputBg px-3 py-2 text-xs focus:border-accent ${fieldHighlight('durationHours')}`}
                  />
                  <FieldExtractionBadge
                    field={extractedFields.durationHours}
                    preservedManual={preservedFields.durationHours}
                    onApplyValue={(v) => applyFieldValue('durationHours', v)}
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-secondaryText">
                <input
                  type="checkbox"
                  {...register('isOutdoor')}
                  className="h-3.5 w-3.5 rounded border-border"
                />
                Outdoor venue (enables weather contingency assessment)
              </label>
            </div>
          )}

          {step === 1 && (
            <div className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="ev-guests"
                    className="mb-1.5 block text-xs font-medium text-secondaryText"
                  >
                    Estimated Guests
                  </label>
                  <input
                    id="ev-guests"
                    type="number"
                    aria-invalid={Boolean(errors.guestCount)}
                    {...register('guestCount', { valueAsNumber: true })}
                    className={`w-full rounded border bg-inputBg px-3 py-2 text-xs focus:border-accent ${fieldHighlight('guestCount')}`}
                  />
                  {errors.guestCount && (
                    <p role="alert" className="mt-1 text-[11px] text-danger">
                      {errors.guestCount.message}
                    </p>
                  )}
                  <FieldExtractionBadge
                    field={extractedFields.guestCount}
                    preservedManual={preservedFields.guestCount}
                    onApplyValue={(v) => applyFieldValue('guestCount', v)}
                  />
                </div>
                <div>
                  <label
                    htmlFor="ev-style"
                    className="mb-1.5 block text-xs font-medium text-secondaryText"
                  >
                    Preferred Style
                  </label>
                  <input
                    id="ev-style"
                    {...register('style')}
                    placeholder="Corporate Minimal / Festival Stage / Formal"
                    className={`w-full rounded border bg-inputBg px-3 py-2 text-xs focus:border-accent ${fieldHighlight('style')}`}
                  />
                  <FieldExtractionBadge
                    field={extractedFields.style}
                    preservedManual={preservedFields.style}
                    onApplyValue={(v) => applyFieldValue('style', v)}
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="ev-description"
                  className="mb-1.5 block text-xs font-medium text-secondaryText"
                >
                  Event Description
                </label>
                <textarea
                  id="ev-description"
                  rows={3}
                  aria-invalid={Boolean(errors.description)}
                  {...register('description')}
                  placeholder="Describe the agenda, audience, goals, and key constraints..."
                  className={`w-full rounded border bg-inputBg px-3 py-2 text-xs focus:border-accent ${fieldHighlight('description')}`}
                />
                {errors.description && (
                  <p role="alert" className="mt-1 text-[11px] text-danger">
                    {errors.description.message}
                  </p>
                )}
                <FieldExtractionBadge
                  field={extractedFields.description}
                  preservedManual={preservedFields.description}
                  onApplyValue={(v) => applyFieldValue('description', v)}
                />
              </div>

              <div>
                <label
                  htmlFor="ev-activities"
                  className="mb-1.5 block text-xs font-medium text-secondaryText"
                >
                  Activities (comma-separated)
                </label>
                <input
                  id="ev-activities"
                  {...register('activitiesText')}
                  placeholder="Keynote, Panel Discussion, Networking Lunch, Hackathon Showcase"
                  className="w-full rounded border border-border bg-inputBg px-3 py-2 text-xs focus:border-accent"
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="ev-catering"
                    className="mb-1.5 block text-xs font-medium text-secondaryText"
                  >
                    Catering Requirements
                  </label>
                  <input
                    id="ev-catering"
                    {...register('catering')}
                    placeholder="Buffet lunch, vegetarian & vegan options, coffee breaks"
                    className="w-full rounded border border-border bg-inputBg px-3 py-2 text-xs focus:border-accent"
                  />
                </div>
                <div>
                  <label
                    htmlFor="ev-venue"
                    className="mb-1.5 block text-xs font-medium text-secondaryText"
                  >
                    Venue Requirements
                  </label>
                  <input
                    id="ev-venue"
                    {...register('venue')}
                    placeholder="Main hall + 2 breakout rooms, wheelchair access"
                    className="w-full rounded border border-border bg-inputBg px-3 py-2 text-xs focus:border-accent"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="ev-equipment"
                  className="mb-1.5 block text-xs font-medium text-secondaryText"
                >
                  Equipment Requirements (comma-separated)
                </label>
                <input
                  id="ev-equipment"
                  {...register('equipmentText')}
                  placeholder="Projector, Wireless Mics, Stage Lighting, Backup Generator"
                  className="w-full rounded border border-border bg-inputBg px-3 py-2 text-xs focus:border-accent"
                />
              </div>

              <div>
                <label
                  htmlFor="ev-special"
                  className="mb-1.5 block text-xs font-medium text-secondaryText"
                >
                  Special Requirements / Constraints
                </label>
                <input
                  id="ev-special"
                  {...register('special')}
                  placeholder="Fire safety clearance, strict 10 PM noise curfew, VIP security"
                  className="w-full rounded border border-border bg-inputBg px-3 py-2 text-xs focus:border-accent"
                />
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label
                    htmlFor="ev-budget"
                    className="mb-1.5 block text-xs font-medium text-secondaryText"
                  >
                    Total Available Budget
                  </label>
                  <input
                    id="ev-budget"
                    type="number"
                    aria-invalid={Boolean(errors.budget)}
                    {...register('budget', { valueAsNumber: true })}
                    className={`w-full rounded border bg-inputBg px-3 py-2 font-mono text-xs focus:border-accent ${fieldHighlight('budget')}`}
                  />
                  {errors.budget && (
                    <p role="alert" className="mt-1 text-[11px] text-danger">
                      {errors.budget.message}
                    </p>
                  )}
                  <FieldExtractionBadge
                    field={extractedFields.budget}
                    preservedManual={preservedFields.budget}
                    onApplyValue={(v) => applyFieldValue('budget', v)}
                  />
                </div>

                <div>
                  <label
                    htmlFor="ev-currency"
                    className="mb-1.5 block text-xs font-medium text-secondaryText"
                  >
                    Currency
                  </label>
                  <select
                    id="ev-currency"
                    {...register('currency')}
                    className={`w-full rounded border bg-inputBg px-3 py-2 text-xs focus:border-accent ${fieldHighlight('currency')}`}
                  >
                    <option value="INR">INR (₹)</option>
                    <option value="USD">USD ($)</option>
                    <option value="EUR">EUR (€)</option>
                    <option value="GBP">GBP (£)</option>
                  </select>
                  <FieldExtractionBadge
                    field={extractedFields.currency}
                    preservedManual={preservedFields.currency}
                    onApplyValue={(v) => applyFieldValue('currency', v)}
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="ev-reserve"
                  className="mb-1.5 block text-xs font-medium text-secondaryText"
                >
                  Emergency Reserve Preference (%)
                </label>
                <input
                  id="ev-reserve"
                  type="number"
                  min={0}
                  max={50}
                  {...register('emergencyReservePercent', { valueAsNumber: true })}
                  className="w-full rounded border border-border bg-inputBg px-3 py-2 font-mono text-xs focus:border-accent"
                />
                <p className="mt-1 text-[11px] text-mutedText">
                  Reserve allocated:{' '}
                  {formatCurrency(
                    (values.budget || 0) * ((values.emergencyReservePercent || 0) / 100),
                    values.currency
                  )}
                </p>
              </div>

              <div>
                <label
                  htmlFor="ev-priorities"
                  className="mb-1.5 block text-xs font-medium text-secondaryText"
                >
                  Budget Priorities (comma-separated)
                </label>
                <input
                  id="ev-priorities"
                  {...register('budgetPrioritiesText')}
                  className="w-full rounded border border-border bg-inputBg px-3 py-2 text-xs focus:border-accent"
                />
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4 text-xs">
              <div className="flex items-center justify-between border-b border-border pb-3">
                <div>
                  <div className="text-sm font-semibold text-primaryText">{values.name}</div>
                  <div className="text-secondaryText">
                    {values.category} · {values.location}{' '}
                    {values.isOutdoor ? '(Outdoor)' : '(Indoor)'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setStep(0)}
                  className="text-xs text-accentText hover:underline"
                >
                  Edit details
                </button>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded border border-border bg-surface p-3">
                  <div className="text-mutedText">Schedule Window</div>
                  <div className="mt-1 font-medium">
                    {values.date} · {values.startTime}–{values.endTime}
                  </div>
                </div>
                <div className="rounded border border-border bg-surface p-3">
                  <div className="text-mutedText">Guest Target</div>
                  <div className="mt-1 font-medium">{values.guestCount} guests</div>
                </div>
                <div className="rounded border border-border bg-surface p-3">
                  <div className="text-mutedText">Total Budget</div>
                  <div className="mt-1 font-mono font-medium">
                    {formatCurrency(values.budget, values.currency)} (
                    {values.emergencyReservePercent}% reserve)
                  </div>
                </div>
              </div>

              <div className="rounded border border-border bg-inputBg p-3">
                <div className="text-mutedText">Description</div>
                <p className="mt-1 text-secondaryText">{values.description}</p>
              </div>
            </div>
          )}

          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
            <button
              type="button"
              disabled={step === 0}
              onClick={() => setStep((s) => Math.max(0, s - 1))}
              className="inline-flex items-center gap-1.5 rounded border border-border bg-surface px-3 py-2 text-xs text-primaryText disabled:opacity-40"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back
            </button>

            {step < STEPS.length - 1 ? (
              <button
                type="button"
                onClick={handleNext}
                className="inline-flex items-center gap-1.5 rounded bg-accent px-4 py-2 text-xs font-semibold text-accentFg hover:bg-accentHover"
              >
                Continue
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            ) : (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleSubmit((d) => onSubmit(d, false))}
                  className="inline-flex items-center gap-1.5 rounded border border-border bg-surface px-3.5 py-2 text-xs font-medium text-primaryText hover:border-accent/50 disabled:opacity-60"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Save as Draft
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleSubmit((d) => onSubmit(d, true))}
                  className="inline-flex items-center gap-1.5 rounded bg-accent px-4 py-2 text-xs font-semibold text-accentFg hover:bg-accentHover disabled:opacity-60"
                >
                  <Cpu className="h-3.5 w-3.5" />
                  {submitting ? 'Creating...' : 'Submit for AI Planning'}
                </button>
              </div>
            )}
          </div>
        </form>
      </div>
    </AppLayout>
  );
}
