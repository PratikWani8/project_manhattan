import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Store, Check, Trash2 } from 'lucide-react';
import { apiRequest } from '../../services/api';
import { EventItem, VendorItem } from '../../types';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { EmptyState } from '../../components/ui/EmptyState';
import { Modal } from '../../components/ui/Modal';
import { formatCurrency } from '../../utils/format';

const VENDOR_CATEGORIES = [
  'Venues',
  'Catering',
  'Decorators',
  'Photographers',
  'Sound and lighting',
  'Transportation',
  'Equipment rentals',
] as const;

export function VendorsTab({ event }: { event: EventItem }) {
  const queryClient = useQueryClient();
  const [showAdd, setShowAdd] = useState(false);

  const [name, setName] = useState('');
  const [category, setCategory] = useState<(typeof VENDOR_CATEGORIES)[number]>('Venues');
  const [person, setPerson] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [quotedPrice, setQuotedPrice] = useState('');
  const [availability, setAvailability] = useState<VendorItem['availability']>('available');
  const [notes, setNotes] = useState('');

  const vendorsQuery = useQuery({
    queryKey: ['event', event._id, 'vendors'],
    queryFn: () => apiRequest<{ vendors: VendorItem[] }>(`/api/events/${event._id}/vendors`),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/api/events/${event._id}/vendors`, {
        method: 'POST',
        body: JSON.stringify({
          name,
          category,
          contact: { person, phone, email },
          quotedPrice: Number(quotedPrice),
          currency: event.currency,
          availability,
          notes,
        }),
      }),
    onSuccess: () => {
      setName('');
      setQuotedPrice('');
      setNotes('');
      setShowAdd(false);
      queryClient.invalidateQueries({ queryKey: ['event', event._id, 'vendors'] });
    },
  });

  const toggleSelectMutation = useMutation({
    mutationFn: ({ vendorId, selected }: { vendorId: string; selected: boolean }) =>
      apiRequest(`/api/events/${event._id}/vendors/${vendorId}`, {
        method: 'PATCH',
        body: JSON.stringify({ selected }),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['event', event._id, 'vendors'] }),
  });

  const deleteMutation = useMutation({
    mutationFn: (vendorId: string) =>
      apiRequest(`/api/events/${event._id}/vendors/${vendorId}`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['event', event._id, 'vendors'] }),
  });

  const vendors = vendorsQuery.data?.vendors || [];
  const selectedTotal = vendors.filter((v) => v.selected).reduce((s, v) => s + v.quotedPrice, 0);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-card p-4 shadow-card">
        <div>
          <h2 className="text-sm font-semibold">Vendor Quote Intelligence</h2>
          <p className="mt-0.5 text-xs text-secondaryText">
            Compare user-verified vendor quotes. Selected quotes total:{' '}
            <span className="font-mono text-primaryText">
              {formatCurrency(selectedTotal, event.currency)}
            </span>
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowAdd(true)}
          className="inline-flex items-center gap-1.5 rounded bg-accent px-3 py-1.5 text-xs font-semibold text-accentFg hover:bg-accentHover"
        >
          <Plus className="h-3.5 w-3.5" />
          Add Vendor Quote
        </button>
      </div>

      {vendors.length === 0 ? (
        <EmptyState
          icon={<Store className="h-5 w-5" />}
          title="No vendor quotes recorded"
          description="Add real vendor quotations to compare pricing and availability without fabricated market rates."
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {vendors.map((v) => (
            <div
              key={v._id}
              className={`rounded-md border bg-card p-4 text-xs shadow-card ${
                v.selected ? 'border-success/50' : 'border-border'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-[11px] text-accentText">{v.category}</div>
                  <div className="mt-0.5 text-sm font-semibold text-primaryText">{v.name}</div>
                </div>
                <StatusBadge
                  label={v.availability}
                  tone={
                    v.availability === 'available'
                      ? 'success'
                      : v.availability === 'tentative'
                        ? 'warning'
                        : 'neutral'
                  }
                />
              </div>

              <div className="mt-3 font-mono text-lg font-semibold text-primaryText">
                {formatCurrency(v.quotedPrice, v.currency)}
              </div>

              <div className="mt-2 space-y-1 text-[11px] text-secondaryText">
                {v.contact?.person && <div>Contact: {v.contact.person}</div>}
                {v.contact?.phone && <div>Phone: {v.contact.phone}</div>}
                {v.contact?.email && <div>Email: {v.contact.email}</div>}
                {v.notes && <p className="pt-1 text-mutedText">{v.notes}</p>}
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-border pt-3">
                <button
                  type="button"
                  onClick={() =>
                    toggleSelectMutation.mutate({ vendorId: v._id, selected: !v.selected })
                  }
                  className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-[11px] font-medium ${
                    v.selected
                      ? 'bg-success/20 text-success'
                      : 'border border-border bg-surface text-primaryText'
                  }`}
                >
                  <Check className="h-3 w-3" />
                  {v.selected ? 'Selected' : 'Select Vendor'}
                </button>
                <button
                  type="button"
                  aria-label={`Remove vendor ${v.name}`}
                  onClick={() => deleteMutation.mutate(v._id)}
                  className="text-mutedText hover:text-danger"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal open={showAdd} onClose={() => setShowAdd(false)} labelledBy="add-vendor-title">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
          className="space-y-3"
        >
          <h3 id="add-vendor-title" className="text-sm font-semibold">
            Add Vendor Quotation
          </h3>
          <input
            aria-label="Vendor business name"
            required
            placeholder="Vendor business name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full rounded border border-border bg-inputBg px-3 py-2"
          />
          <div className="grid grid-cols-2 gap-3">
            <select
              aria-label="Vendor category"
              value={category}
              onChange={(e) => setCategory(e.target.value as typeof category)}
              className="rounded border border-border bg-inputBg px-2 py-2"
            >
              {VENDOR_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <input
              aria-label="Vendor quote amount"
              type="number"
              required
              min={0}
              placeholder={`Quote (${event.currency})`}
              value={quotedPrice}
              onChange={(e) => setQuotedPrice(e.target.value)}
              className="rounded border border-border bg-inputBg px-3 py-2 font-mono"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <input
              aria-label="Contact person"
              placeholder="Contact person"
              value={person}
              onChange={(e) => setPerson(e.target.value)}
              className="rounded border border-border bg-inputBg px-3 py-2"
            />
            <select
              aria-label="Vendor availability"
              value={availability}
              onChange={(e) => setAvailability(e.target.value as VendorItem['availability'])}
              className="rounded border border-border bg-inputBg px-2 py-2"
            >
              <option value="available">available</option>
              <option value="tentative">tentative</option>
              <option value="unavailable">unavailable</option>
              <option value="unverified">unverified</option>
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <input
              aria-label="Vendor phone"
              placeholder="Phone"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="rounded border border-border bg-inputBg px-3 py-2"
            />
            <input
              aria-label="Vendor email"
              placeholder="Email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="rounded border border-border bg-inputBg px-3 py-2"
            />
          </div>
          <textarea
            aria-label="Quote scope and inclusions"
            rows={2}
            placeholder="Quote scope & inclusions"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="w-full rounded border border-border bg-inputBg px-3 py-2"
          />
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              className="rounded border border-border px-3 py-1.5 text-secondaryText"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={createMutation.isPending}
              className="rounded bg-accent px-4 py-1.5 font-semibold text-accentFg hover:bg-accentHover"
            >
              Save Quote
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
