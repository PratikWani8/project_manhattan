
import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { QRCodeSVG } from 'qrcode.react';
import {
  Plus,
  QrCode,
  ScanLine,
  Users,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';

import { apiRequest, ApiError } from '../../services/api';
import { EventItem, GuestItem } from '../../types';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { MetricCard } from '../../components/ui/MetricCard';
import { EmptyState } from '../../components/ui/EmptyState';
import { Modal } from '../../components/ui/Modal';

export function GuestsTab({ event }: { event: EventItem }) {
  const queryClient = useQueryClient();

  const [showAdd, setShowAdd] = useState(false);
  const [qrGuest, setQrGuest] = useState<GuestItem | null>(null);
  const [scanCode, setScanCode] = useState('');

  const [checkInMsg, setCheckInMsg] = useState<{
    tone: 'success' | 'error';
    text: string;
  } | null>(null);

  const [addError, setAddError] = useState<string | null>(null);
  const [rsvpError, setRsvpError] = useState<string | null>(null);

  // Guest form state
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [group, setGroup] = useState('General');
  const [dietary, setDietary] = useState('');
  const [accessibility, setAccessibility] = useState('');

  // Fetch guests
  const guestsQuery = useQuery({
    queryKey: ['event', event._id, 'guests'],
    queryFn: () =>
      apiRequest<{ guests: GuestItem[] }>(
        `/api/events/${event._id}/guests`
      ),
    retry: 1,
  });

  // Add guest
  const addMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/api/events/${event._id}/guests`, {
        method: 'POST',
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim(),
          group: group.trim() || 'General',
          dietaryRequirements: dietary.trim(),
          accessibilityRequirements: accessibility.trim(),
        }),
      }),

    onSuccess: () => {
      setName('');
      setEmail('');
      setGroup('General');
      setDietary('');
      setAccessibility('');
      setAddError(null);
      setShowAdd(false);

      queryClient.invalidateQueries({
        queryKey: ['event', event._id, 'guests'],
      });
    },

    onError: (err) => {
      setAddError(
        err instanceof ApiError
          ? err.message
          : 'Failed to create guest invitation. Please try again.'
      );
    },
  });

  // Update RSVP
  const rsvpMutation = useMutation({
    mutationFn: ({
      guestId,
      rsvpStatus,
    }: {
      guestId: string;
      rsvpStatus: GuestItem['rsvpStatus'];
    }) =>
      apiRequest(`/api/events/${event._id}/guests/${guestId}`, {
        method: 'PATCH',
        body: JSON.stringify({ rsvpStatus }),
      }),

    onSuccess: () => {
      setRsvpError(null);

      queryClient.invalidateQueries({
        queryKey: ['event', event._id, 'guests'],
      });
    },

    onError: (err) => {
      setRsvpError(
        err instanceof ApiError
          ? err.message
          : 'Failed to update RSVP status. Please try again.'
      );

      // Restore the server's actual RSVP status.
      queryClient.invalidateQueries({
        queryKey: ['event', event._id, 'guests'],
      });
    },
  });

  // QR check-in
  const checkInMutation = useMutation({
    mutationFn: (invitationId: string) =>
      apiRequest<{ message: string }>(
        `/api/events/${event._id}/guests/check-in`,
        {
          method: 'POST',
          body: JSON.stringify({ invitationId }),
        }
      ),

    onSuccess: (res) => {
      setCheckInMsg({
        tone: 'success',
        text: res.message,
      });

      setScanCode('');
      setQrGuest(null);

      queryClient.invalidateQueries({
        queryKey: ['event', event._id, 'guests'],
      });
    },

    onError: (err) => {
      setCheckInMsg({
        tone: 'error',
        text:
          err instanceof ApiError
            ? err.message
            : 'Check-in failed. Please try again.',
      });
    },
  });

  const guests = guestsQuery.data?.guests || [];

  const confirmed = guests.filter(
    (g) => g.rsvpStatus === 'confirmed'
  ).length;

  const checkedIn = guests.filter(
    (g) => g.checkInStatus === 'checked_in'
  ).length;

  const handleCheckIn = (invitationId: string) => {
    const code = invitationId.trim();

    if (!code || checkInMutation.isPending) return;

    setCheckInMsg(null);
    checkInMutation.mutate(code);
  };

  return (
    <div className="space-y-4">
      {/* Guest Metrics */}
      <div className="grid gap-4 sm:grid-cols-4">
        <MetricCard label="Target Capacity" value={event.guestCount} />
        <MetricCard label="Invited Guests" value={guests.length} />
        <MetricCard
          label="Confirmed RSVPs"
          value={confirmed}
          tone="accent"
        />
        <MetricCard
          label="Checked In"
          value={checkedIn}
          tone="success"
        />
      </div>

      {/* RSVP Error */}
      {rsvpError && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{rsvpError}</span>
          <button
            type="button"
            onClick={() => setRsvpError(null)}
            className="ml-auto underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* QR Check-In Validator */}
      <div className="rounded-md border border-border bg-card p-4 shadow-card">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleCheckIn(scanCode);
            }}
            className="flex flex-1 items-center gap-2"
          >
            <ScanLine className="h-4 w-4 shrink-0 text-accent" />

            <input
              aria-label="QR Invitation ID"
              value={scanCode}
              onChange={(e) => setScanCode(e.target.value)}
              placeholder="Scan or paste QR Invitation ID"
              className="w-full max-w-md rounded border border-border bg-inputBg px-3 py-1.5 font-mono text-xs"
            />

            <button
              type="submit"
              disabled={
                checkInMutation.isPending || !scanCode.trim()
              }
              className="shrink-0 rounded bg-success px-3 py-1.5 text-xs font-semibold text-successFg disabled:cursor-not-allowed disabled:opacity-50"
            >
              {checkInMutation.isPending
                ? 'Verifying...'
                : 'Verify & Check In'}
            </button>
          </form>

          <button
            type="button"
            onClick={() => {
              setAddError(null);
              setShowAdd(true);
            }}
            className="inline-flex items-center justify-center gap-1.5 rounded bg-accent px-3 py-1.5 text-xs font-semibold text-accentFg hover:bg-accentHover"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Guest
          </button>
        </div>

        {/* Check-In Feedback */}
        {checkInMsg && (
          <div
            role={checkInMsg.tone === 'error' ? 'alert' : 'status'}
            aria-live="polite"
            className={`mt-3 flex items-center gap-2 rounded border px-3 py-2 text-xs ${
              checkInMsg.tone === 'success'
                ? 'border-success/30 bg-success/10 text-success'
                : 'border-danger/30 bg-danger/10 text-danger'
            }`}
          >
            {checkInMsg.tone === 'success' ? (
              <CheckCircle2
                className="h-4 w-4"
                aria-hidden="true"
              />
            ) : (
              <AlertCircle
                className="h-4 w-4"
                aria-hidden="true"
              />
            )}

            <span>{checkInMsg.text}</span>
          </div>
        )}
      </div>

      {/* Guest List */}
      {guestsQuery.isLoading ? (
        <div className="rounded-md border border-border bg-card p-8 text-center">
          <p className="text-sm text-mutedText">
            Loading guests...
          </p>
        </div>
      ) : guestsQuery.isError ? (
        <div className="rounded-md border border-danger/30 bg-card p-8 text-center">
          <AlertCircle className="mx-auto mb-2 h-6 w-6 text-danger" />

          <p className="text-sm font-medium text-primaryText">
            Failed to load guests
          </p>

          <p className="mt-1 text-xs text-mutedText">
            Please check your connection and try again.
          </p>

          <button
            type="button"
            onClick={() => guestsQuery.refetch()}
            disabled={guestsQuery.isFetching}
            className="mt-3 rounded bg-accent px-3 py-2 text-xs font-semibold text-accentFg disabled:opacity-50"
          >
            {guestsQuery.isFetching ? 'Retrying...' : 'Retry'}
          </button>
        </div>
      ) : guests.length === 0 ? (
        <EmptyState
          icon={<Users className="h-5 w-5" />}
          title="No guests added yet"
          description="Add guests to generate unique QR invitations and track dietary/accessibility requirements."
        />
      ) : (
        <div className="overflow-x-auto rounded-md border border-border bg-card shadow-card">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border bg-sidebar text-[11px] uppercase text-mutedText">
              <tr>
                <th scope="col" className="px-4 py-2.5">
                  Guest
                </th>
                <th scope="col" className="px-4 py-2.5">
                  Group
                </th>
                <th scope="col" className="px-4 py-2.5">
                  RSVP
                </th>
                <th scope="col" className="px-4 py-2.5">
                  Dietary / Access
                </th>
                <th scope="col" className="px-4 py-2.5">
                  Invitation ID
                </th>
                <th scope="col" className="px-4 py-2.5">
                  Check-In
                </th>
                <th scope="col" className="px-4 py-2.5 text-right">
                  QR
                </th>
              </tr>
            </thead>

            <tbody className="divide-y divide-border">
              {guests.map((g) => (
                <tr key={g._id}>
                  <td className="px-4 py-3">
                    <div className="font-medium text-primaryText">
                      {g.name}
                    </div>
                    <div className="text-[11px] text-mutedText">
                      {g.email}
                    </div>
                  </td>

                  <td className="px-4 py-3 text-secondaryText">
                    {g.group}
                  </td>

                  <td className="px-4 py-3">
                    <select
                      aria-label={`RSVP status for ${g.name}`}
                      value={g.rsvpStatus}
                      disabled={rsvpMutation.isPending}
                      onChange={(e) => {
                        setRsvpError(null);

                        rsvpMutation.mutate({
                          guestId: g._id,
                          rsvpStatus: e.target.value as GuestItem['rsvpStatus'],
                        });
                      }}
                      className="rounded border border-border bg-inputBg px-2 py-1 text-xs disabled:opacity-50"
                    >
                      <option value="invited">invited</option>
                      <option value="confirmed">confirmed</option>
                      <option value="pending">pending</option>
                      <option value="declined">declined</option>
                    </select>
                  </td>

                  <td className="px-4 py-3 text-[11px] text-secondaryText">
                    {[
                      g.dietaryRequirements,
                      g.accessibilityRequirements,
                    ]
                      .filter(Boolean)
                      .join(' · ') || 'None'}
                  </td>

                  <td className="px-4 py-3 font-mono text-[11px] text-accentText">
                    {g.invitationId}
                  </td>

                  <td className="px-4 py-3">
                    <StatusBadge
                      label={
                        g.checkInStatus === 'checked_in'
                          ? 'Checked In'
                          : 'Pending'
                      }
                      tone={
                        g.checkInStatus === 'checked_in'
                          ? 'success'
                          : 'neutral'
                      }
                    />
                  </td>

                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => setQrGuest(g)}
                      className="inline-flex items-center gap-1 rounded border border-border bg-surface px-2 py-1 text-[11px] hover:border-accent"
                    >
                      <QrCode className="h-3.5 w-3.5" />
                      Pass
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Add Guest Modal */}
      <Modal
        open={showAdd}
        onClose={() => {
          if (!addMutation.isPending) {
            setShowAdd(false);
            setAddError(null);
          }
        }}
        labelledBy="add-guest-title"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();

            if (addMutation.isPending) return;

            setAddError(null);
            addMutation.mutate();
          }}
          className="space-y-3"
        >
          <h3
            id="add-guest-title"
            className="text-sm font-semibold"
          >
            Register Guest
          </h3>

          {addError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded border border-danger/30 bg-danger/10 p-2 text-xs text-danger"
            >
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{addError}</span>
            </div>
          )}

          <input
            aria-label="Guest full name"
            required
            maxLength={100}
            placeholder="Full name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full rounded border border-border bg-inputBg px-3 py-2"
          />

          <input
            aria-label="Guest email address"
            type="email"
            required
            maxLength={254}
            placeholder="Email address"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full rounded border border-border bg-inputBg px-3 py-2"
          />

          <input
            aria-label="Guest group"
            maxLength={50}
            placeholder="Group (VIP, Speakers, General, Crew)"
            value={group}
            onChange={(e) => setGroup(e.target.value)}
            className="w-full rounded border border-border bg-inputBg px-3 py-2"
          />

          <input
            aria-label="Dietary requirements"
            maxLength={500}
            placeholder="Dietary requirements"
            value={dietary}
            onChange={(e) => setDietary(e.target.value)}
            className="w-full rounded border border-border bg-inputBg px-3 py-2"
          />

          <input
            aria-label="Accessibility requirements"
            maxLength={500}
            placeholder="Accessibility requirements"
            value={accessibility}
            onChange={(e) => setAccessibility(e.target.value)}
            className="w-full rounded border border-border bg-inputBg px-3 py-2"
          />

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={addMutation.isPending}
              onClick={() => {
                setShowAdd(false);
                setAddError(null);
              }}
              className="rounded border border-border px-3 py-1.5 text-secondaryText disabled:opacity-50"
            >
              Cancel
            </button>

            <button
              type="submit"
              disabled={addMutation.isPending}
              className="rounded bg-accent px-4 py-1.5 font-semibold text-accentFg hover:bg-accentHover disabled:cursor-not-allowed disabled:opacity-50"
            >
              {addMutation.isPending
                ? 'Creating...'
                : 'Create Invitation'}
            </button>
          </div>
        </form>
      </Modal>

      {/* QR Pass Modal */}
      <Modal
        open={Boolean(qrGuest)}
        onClose={() => {
          if (!checkInMutation.isPending) {
            setQrGuest(null);
          }
        }}
        labelledBy="qr-pass-title"
        maxWidthClass="max-w-xs"
      >
        {qrGuest && (
          <div className="text-center">
            <h3
              id="qr-pass-title"
              className="text-sm font-semibold text-primaryText"
            >
              {qrGuest.name}
            </h3>

            <div className="mt-0.5 text-secondaryText">
              {event.name}
            </div>

            <div className="my-4 inline-block rounded border border-border bg-white p-3">
              <QRCodeSVG
                value={qrGuest.invitationId}
                size={160}
                role="img"
                aria-label={`QR invitation code for ${qrGuest.name}: ${qrGuest.invitationId}`}
              />
            </div>

            <div className="font-mono text-xs text-accentText">
              {qrGuest.invitationId}
            </div>

            <div className="mt-4 flex justify-center gap-2">
              <button
                type="button"
                disabled={
                  checkInMutation.isPending ||
                  qrGuest.checkInStatus === 'checked_in'
                }
                onClick={() => {
                  handleCheckIn(qrGuest.invitationId);
                }}
                className="rounded bg-success px-3 py-1.5 font-semibold text-successFg disabled:cursor-not-allowed disabled:opacity-50"
              >
                {qrGuest.checkInStatus === 'checked_in'
                  ? 'Already Checked In'
                  : checkInMutation.isPending
                    ? 'Checking In...'
                    : 'Check In Now'}
              </button>

              <button
                type="button"
                disabled={checkInMutation.isPending}
                onClick={() => setQrGuest(null)}
                className="rounded border border-border px-3 py-1.5 text-secondaryText disabled:opacity-50"
              >
                Close
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}