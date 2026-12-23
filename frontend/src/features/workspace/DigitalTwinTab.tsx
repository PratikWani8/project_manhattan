import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, ThreeEvent } from '@react-three/fiber';
import { OrbitControls, Text } from '@react-three/drei';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  Box,
  Grid3X3,
  Layers,
  Move,
  Plus,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { apiRequest } from '../../services/api';
import { EventItem, VenueLayoutElement } from '../../types';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { useTheme } from '../../hooks/useTheme';
import {
  analyzeVenueLayout,
  clampElementPosition,
  ELEMENT_DEFAULTS,
  getElementColors,
  svgClientToMeters,
} from './digitalTwinUtils';

const ELEMENT_TYPES = Object.keys(ELEMENT_DEFAULTS) as VenueLayoutElement['type'][];

interface Drag3DState {
  id: string;
  dx: number;
  dz: number;
}

interface Drag2DState {
  id: string;
  offsetX: number;
  offsetY: number;
}

const Venue3DScene = memo(function Venue3DScene({
  widthMeters,
  depthMeters,
  elements,
  selectedId,
  overlappingIds,
  snapStep,
  isDark,
  onSelect,
  onMoveElement,
}: {
  widthMeters: number;
  depthMeters: number;
  elements: VenueLayoutElement[];
  selectedId: string | null;
  overlappingIds: Set<string>;
  snapStep: number;
  isDark: boolean;
  onSelect: (id: string) => void;
  onMoveElement: (id: string, x: number, y: number) => void;
}) {
  const [drag3D, setDrag3D] = useState<Drag3DState | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const elementColors = getElementColors(isDark);

  useEffect(() => {
    if (!drag3D) return;
    const stopDrag = () => setDrag3D(null);
    window.addEventListener('pointerup', stopDrag);
    window.addEventListener('pointercancel', stopDrag);
    return () => {
      window.removeEventListener('pointerup', stopDrag);
      window.removeEventListener('pointercancel', stopDrag);
    };
  }, [drag3D]);

  const activeEl = drag3D ? elements.find((e) => e.id === drag3D.id) || null : null;

  const handleFloorMove = (e: ThreeEvent<PointerEvent>) => {
    if (!drag3D || !activeEl) return;
    e.stopPropagation();
    const rawX = e.point.x + drag3D.dx + widthMeters / 2;
    const rawY = e.point.z + drag3D.dz + depthMeters / 2;
    const next = clampElementPosition(
      rawX,
      rawY,
      activeEl.width,
      activeEl.depth,
      widthMeters,
      depthMeters,
      snapStep
    );
    onMoveElement(activeEl.id, next.x, next.y);
  };

  return (
    <Canvas
      camera={{ position: [0, 22, 24], fov: 45 }}
      style={{ cursor: drag3D ? 'grabbing' : hoveredId ? 'grab' : 'default' }}
    >
      <color attach="background" args={[isDark ? '#08090B' : '#F3F1EB']} />
      <ambientLight intensity={isDark ? 0.75 : 0.9} />
      <directionalLight position={[15, 25, 10]} intensity={0.9} />

      {/* Venue floor */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.05, 0]}>
        <planeGeometry args={[widthMeters, depthMeters]} />
        <meshStandardMaterial color={isDark ? '#13161B' : '#FFFFFF'} />
      </mesh>
      <gridHelper
        args={[
          Math.max(widthMeters, depthMeters),
          20,
          isDark ? '#252A32' : '#D5CFC3',
          isDark ? '#191D23' : '#E7E3DA',
        ]}
      />

      {/* Invisible drag raycast plane */}
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 0, 0]}
        onPointerMove={handleFloorMove}
        onPointerUp={() => setDrag3D(null)}
      >
        <planeGeometry args={[Math.max(widthMeters * 2, 200), Math.max(depthMeters * 2, 200)]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>

      {elements.map((el) => {
        const px = el.x - widthMeters / 2;
        const pz = el.y - depthMeters / 2;
        const height = el.type === 'stage' ? 1.1 : el.type === 'seating' ? 0.5 : 0.8;
        const isOverlapping = overlappingIds.has(el.id);
        const color = isOverlapping
          ? isDark
            ? '#EF7777'
            : '#B84A44'
          : elementColors[el.type] || (isDark ? '#8AA4FF' : '#C8785D');
        const isSelected = selectedId === el.id;

        return (
          <group
            key={el.id}
            position={[px, height / 2, pz]}
            onPointerOver={(e) => {
              e.stopPropagation();
              setHoveredId(el.id);
            }}
            onPointerOut={(e) => {
              e.stopPropagation();
              setHoveredId((prev) => (prev === el.id ? null : prev));
            }}
            onPointerDown={(e) => {
              e.stopPropagation();
              onSelect(el.id);
              setDrag3D({
                id: el.id,
                dx: px - e.point.x,
                dz: pz - e.point.z,
              });
            }}
          >
            <mesh>
              <boxGeometry args={[el.width, height, el.depth]} />
              <meshStandardMaterial
                color={color}
                opacity={isSelected ? 1 : 0.78}
                transparent
                emissive={isSelected ? color : '#000000'}
                emissiveIntensity={isSelected ? 0.25 : 0}
              />
            </mesh>
            <Text
              position={[0, height / 2 + 0.4, 0]}
              fontSize={0.55}
              color={isDark ? '#F5F5F5' : '#292824'}
              anchorX="center"
              anchorY="bottom"
            >
              {el.label}
            </Text>
          </group>
        );
      })}

      <OrbitControls
        enabled={!drag3D}
        enableDamping
        dampingFactor={0.08}
        maxPolarAngle={Math.PI / 2.1}
      />
    </Canvas>
  );
});

export function DigitalTwinTab({ event }: { event: EventItem }) {
  const queryClient = useQueryClient();
  const { isDark } = useTheme();
  const elementColors = getElementColors(isDark);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const lastEventIdRef = useRef(event._id);

  const [viewMode, setViewMode] = useState<'3d' | '2d'>('3d');
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [widthMeters, setWidthMeters] = useState(event.venueLayout?.widthMeters || 30);
  const [depthMeters, setDepthMeters] = useState(event.venueLayout?.depthMeters || 20);
  const [elements, setElements] = useState<VenueLayoutElement[]>(event.venueLayout?.elements || []);
  const [selectedId, setSelectedId] = useState<string | null>(
    event.venueLayout?.elements?.[0]?.id || null
  );
  const [drag2D, setDrag2D] = useState<Drag2DState | null>(null);
  const [isDropActive, setIsDropActive] = useState(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [aiSummary, setAiSummary] = useState<{ rationale: string; changes: string[] } | null>(null);

  const snapStep = snapEnabled ? 0.5 : 0.1;

  useEffect(() => {
    if (lastEventIdRef.current === event._id) return;
    lastEventIdRef.current = event._id;
    setWidthMeters(event.venueLayout?.widthMeters || 30);
    setDepthMeters(event.venueLayout?.depthMeters || 20);
    setElements(event.venueLayout?.elements || []);
    setSelectedId(event.venueLayout?.elements?.[0]?.id || null);
    setHasUnsavedChanges(false);
    setAiSummary(null);
  }, [event._id, event.venueLayout]);

  const optimizeLayoutMutation = useMutation({
    mutationFn: () =>
      apiRequest<{
        proposedLayout: {
          widthMeters: number;
          depthMeters: number;
          elements: VenueLayoutElement[];
        };
        rationale: string;
        changes: string[];
      }>(`/api/events/${event._id}/layout/optimize`, {
        method: 'POST',
        body: JSON.stringify({ widthMeters, depthMeters, elements }),
      }),
    onSuccess: (data) => {
      setWidthMeters(data.proposedLayout.widthMeters);
      setDepthMeters(data.proposedLayout.depthMeters);
      setElements(data.proposedLayout.elements);
      setSelectedId(data.proposedLayout.elements[0]?.id || null);
      setHasUnsavedChanges(true);
      setAiSummary({ rationale: data.rationale, changes: data.changes });
    },
  });

  const saveLayoutMutation = useMutation({
    mutationFn: () =>
      apiRequest(`/api/events/${event._id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          venueLayout: { widthMeters, depthMeters, elements },
        }),
      }),
    onSuccess: () => {
      setHasUnsavedChanges(false);
      queryClient.invalidateQueries({ queryKey: ['event', event._id] });
    },
  });

  const selected = useMemo(
    () => elements.find((e) => e.id === selectedId) || null,
    [elements, selectedId]
  );

  // Planning-level crowd density & bottleneck estimates
  const analysis = useMemo(
    () => analyzeVenueLayout(elements, widthMeters, depthMeters, event.guestCount),
    [elements, widthMeters, depthMeters, event.guestCount]
  );

  const moveElement = useCallback((id: string, x: number, y: number) => {
    setElements((prev) => {
      const current = prev.find((el) => el.id === id);
      if (!current || (current.x === x && current.y === y)) return prev;
      return prev.map((el) => (el.id === id ? { ...el, x, y } : el));
    });
    setHasUnsavedChanges(true);
  }, []);

  const addElementAt = useCallback(
    (type: VenueLayoutElement['type'], rawX?: number, rawY?: number) => {
      const defaults = ELEMENT_DEFAULTS[type];
      setElements((prev) => {
        const pos = clampElementPosition(
          rawX ?? widthMeters / 2,
          rawY ?? depthMeters / 2,
          defaults.width,
          defaults.depth,
          widthMeters,
          depthMeters,
          snapStep
        );
        const newEl: VenueLayoutElement = {
          id: `el-${Date.now().toString().slice(-5)}-${prev.length + 1}`,
          type,
          label: `${type.replace('_', ' ')} ${prev.length + 1}`,
          x: pos.x,
          y: pos.y,
          width: defaults.width,
          depth: defaults.depth,
          capacity: defaults.capacity,
        };
        setSelectedId(newEl.id);
        return [...prev, newEl];
      });
      setHasUnsavedChanges(true);
    },
    [widthMeters, depthMeters, snapStep]
  );

  const updateSelected = useCallback(
    (patch: Partial<VenueLayoutElement>) => {
      if (!selectedId) return;
      setElements((prev) =>
        prev.map((el) => {
          if (el.id !== selectedId) return el;
          const next = { ...el, ...patch };
          const clamped = clampElementPosition(
            next.x,
            next.y,
            next.width,
            next.depth,
            widthMeters,
            depthMeters,
            0.1
          );
          return { ...next, x: clamped.x, y: clamped.y };
        })
      );
      setHasUnsavedChanges(true);
    },
    [selectedId, widthMeters, depthMeters]
  );

  const resetLayout = () => {
    setWidthMeters(event.venueLayout?.widthMeters || 30);
    setDepthMeters(event.venueLayout?.depthMeters || 20);
    setElements(event.venueLayout?.elements || []);
    setSelectedId(event.venueLayout?.elements?.[0]?.id || null);
    setHasUnsavedChanges(false);
    setAiSummary(null);
  };

  const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!drag2D || !svgRef.current) return;
    const dragged = elements.find((el) => el.id === drag2D.id);
    if (!dragged) return;
    const rect = svgRef.current.getBoundingClientRect();
    const pointer = svgClientToMeters(e.clientX, e.clientY, rect, widthMeters, depthMeters);
    const next = clampElementPosition(
      pointer.x - drag2D.offsetX,
      pointer.y - drag2D.offsetY,
      dragged.width,
      dragged.depth,
      widthMeters,
      depthMeters,
      snapStep
    );
    moveElement(dragged.id, next.x, next.y);
  };

  const handleViewportDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDropActive(false);
    const rawType =
      e.dataTransfer?.getData('application/x-threeshots-element') ||
      e.dataTransfer?.getData('text/plain');
    if (!rawType || !ELEMENT_TYPES.includes(rawType as VenueLayoutElement['type'])) return;

    const targetRect =
      viewMode === '2d' && svgRef.current
        ? svgRef.current.getBoundingClientRect()
        : viewportRef.current?.getBoundingClientRect();

    if (targetRect && targetRect.width > 0 && targetRect.height > 0) {
      const dropPos = svgClientToMeters(e.clientX, e.clientY, targetRect, widthMeters, depthMeters);
      addElementAt(rawType as VenueLayoutElement['type'], dropPos.x, dropPos.y);
    } else {
      addElementAt(rawType as VenueLayoutElement['type']);
    }
  };

  const handleElementKeyDown = (e: React.KeyboardEvent<SVGGElement>, el: VenueLayoutElement) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setSelectedId(el.id);
      return;
    }

    const nudgeStep = e.shiftKey ? 2 : snapEnabled ? 0.5 : 1;
    let dx = 0;
    let dy = 0;
    if (e.key === 'ArrowLeft') dx = -nudgeStep;
    else if (e.key === 'ArrowRight') dx = nudgeStep;
    else if (e.key === 'ArrowUp') dy = -nudgeStep;
    else if (e.key === 'ArrowDown') dy = nudgeStep;
    else return;

    e.preventDefault();
    setSelectedId(el.id);
    const next = clampElementPosition(
      el.x + dx,
      el.y + dy,
      el.width,
      el.depth,
      widthMeters,
      depthMeters,
      snapEnabled ? 0.5 : 0.1
    );
    moveElement(el.id, next.x, next.y);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-card p-4 shadow-card">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-semibold">Event Venue Digital Twin</h2>
            <StatusBadge label="Planning Simulation Estimate" tone="neutral" />
            {hasUnsavedChanges && <StatusBadge label="Unsaved changes" tone="warning" />}
          </div>
          <p className="mt-0.5 text-[11px] text-secondaryText">
            Drag and drop venue elements in 2D or 3D, or use arrow keys in 2D Plan to reposition.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-pressed={snapEnabled}
            onClick={() => setSnapEnabled((prev) => !prev)}
            className={`inline-flex items-center gap-1 rounded border px-2.5 py-1.5 text-xs ${
              snapEnabled
                ? 'border-accent/50 bg-accent/10 text-accentText'
                : 'border-border bg-inputBg text-secondaryText'
            }`}
          >
            <Grid3X3 className="h-3.5 w-3.5" aria-hidden="true" />
            Snap 0.5m
          </button>

          <div className="inline-flex rounded border border-border bg-canvas p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setViewMode('3d')}
              className={`inline-flex items-center gap-1 rounded px-2.5 py-1 ${
                viewMode === '3d' ? 'bg-surface text-primaryText' : 'text-secondaryText'
              }`}
            >
              <Box className="h-3.5 w-3.5" aria-hidden="true" />
              3D View
            </button>
            <button
              type="button"
              onClick={() => setViewMode('2d')}
              className={`inline-flex items-center gap-1 rounded px-2.5 py-1 ${
                viewMode === '2d' ? 'bg-surface text-primaryText' : 'text-secondaryText'
              }`}
            >
              <Layers className="h-3.5 w-3.5" aria-hidden="true" />
              2D Plan
            </button>
          </div>

          {hasUnsavedChanges && (
            <button
              type="button"
              onClick={resetLayout}
              className="inline-flex items-center gap-1 rounded border border-border bg-surface px-2.5 py-1.5 text-xs text-secondaryText hover:text-primaryText"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Reset
            </button>
          )}

          <button
            type="button"
            disabled={optimizeLayoutMutation.isPending || saveLayoutMutation.isPending}
            onClick={() => optimizeLayoutMutation.mutate()}
            className="inline-flex items-center gap-1.5 rounded border border-accent/40 bg-accent/10 px-3 py-1.5 text-xs font-medium text-accentText hover:bg-accent/20 disabled:opacity-60"
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            {optimizeLayoutMutation.isPending ? 'Optimizing...' : 'Optimize with AI'}
          </button>

          <button
            type="button"
            disabled={saveLayoutMutation.isPending}
            onClick={() => saveLayoutMutation.mutate()}
            className="inline-flex items-center gap-1.5 rounded bg-accent px-3 py-1.5 text-xs font-semibold text-accentFg hover:bg-accentHover disabled:opacity-60"
          >
            <Save className="h-3.5 w-3.5" aria-hidden="true" />
            {saveLayoutMutation.isPending ? 'Saving...' : 'Save Layout'}
          </button>
        </div>
      </div>

      {optimizeLayoutMutation.isError && (
        <div
          role="alert"
          className="rounded border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger"
        >
          {(optimizeLayoutMutation.error as Error).message || 'AI layout optimization failed.'}
        </div>
      )}

      {saveLayoutMutation.isError && (
        <div
          role="alert"
          className="rounded border border-danger/30 bg-danger/10 px-3 py-2 text-xs text-danger"
        >
          {(saveLayoutMutation.error as Error).message || 'Failed to save venue layout.'}
        </div>
      )}

      {aiSummary && (
        <div className="rounded border border-accent/30 bg-accent/10 p-3 text-xs text-primaryText">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 font-semibold text-accentText">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              AI Layout Optimization Applied (Review &amp; Save to persist)
            </div>
            <button
              type="button"
              onClick={() => setAiSummary(null)}
              className="text-[11px] text-secondaryText hover:text-primaryText"
            >
              Dismiss
            </button>
          </div>
          <p className="mt-1 text-secondaryText">{aiSummary.rationale}</p>
          {aiSummary.changes.length > 0 && (
            <ul className="mt-1.5 list-disc pl-5 text-secondaryText">
              {aiSummary.changes.map((c, idx) => (
                <li key={idx}>{c}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Metrics & Warnings */}
      <div className="grid gap-3 text-xs sm:grid-cols-4">
        <div className="rounded border border-border bg-card p-3 shadow-card">
          <div className="text-mutedText">Floor Footprint</div>
          <div className="mt-1 font-mono text-sm font-semibold">
            {widthMeters}m × {depthMeters}m ({analysis.floorArea} m²)
          </div>
        </div>
        <div className="rounded border border-border bg-card p-3 shadow-card">
          <div className="text-mutedText">Est. Seating Capacity</div>
          <div className="mt-1 font-mono text-sm font-semibold">
            {analysis.totalSeatingCapacity} / {event.guestCount} guests
          </div>
        </div>
        <div className="rounded border border-border bg-card p-3 shadow-card">
          <div className="text-mutedText">Est. Density</div>
          <div className="mt-1 font-mono text-sm font-semibold">
            {analysis.areaPerGuest} m²/guest
          </div>
        </div>
        <div className="rounded border border-border bg-card p-3 shadow-card">
          <div className="text-mutedText">Pathway Checks</div>
          <div className="mt-1 font-medium text-primaryText">
            {analysis.warnings.length === 0 ? 'Clear' : `${analysis.warnings.length} alert(s)`}
          </div>
        </div>
      </div>

      {analysis.warnings.length > 0 && (
        <div className="rounded border border-warning/30 bg-warning/10 p-3 text-xs text-warning">
          <div className="flex items-center gap-1.5 font-semibold">
            <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
            Estimated Layout Bottlenecks &amp; Alerts
          </div>
          <ul className="mt-1 list-disc pl-5">
            {analysis.warnings.map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        {/* Viewport (3D or 2D fallback) */}
        <div
          ref={viewportRef}
          onDragOver={(e) => {
            e.preventDefault();
            if (!isDropActive) setIsDropActive(true);
          }}
          onDragLeave={() => setIsDropActive(false)}
          onDrop={handleViewportDrop}
          className={`relative h-[420px] overflow-hidden rounded-md border bg-canvas transition-colors lg:col-span-2 ${
            isDropActive ? 'border-accent' : 'border-border'
          }`}
          role="region"
          aria-label={`Venue layout viewport in ${viewMode.toUpperCase()} mode`}
        >
          <p className="sr-only">
            Venue footprint {widthMeters} by {depthMeters} meters with {elements.length} placed
            elements: {elements.map((el) => `${el.label} at ${el.x}m, ${el.y}m`).join('; ')}.
          </p>
          {selected && (
            <div className="pointer-events-none absolute left-3 top-3 z-10 inline-flex items-center gap-1.5 rounded border border-border bg-canvas/90 px-2.5 py-1 text-[11px] text-primaryText">
              <Move className="h-3 w-3 text-accent" aria-hidden="true" />
              <span>
                {selected.label}: {selected.x}m, {selected.y}m
              </span>
            </div>
          )}
          {viewMode === '3d' ? (
            <Venue3DScene
              widthMeters={widthMeters}
              depthMeters={depthMeters}
              elements={elements}
              selectedId={selectedId}
              overlappingIds={analysis.overlappingIds}
              snapStep={snapStep}
              isDark={isDark}
              onSelect={setSelectedId}
              onMoveElement={moveElement}
            />
          ) : (
            <div className="relative h-full w-full overflow-auto p-4">
              <svg
                ref={svgRef}
                data-testid="digital-twin-2d-svg"
                aria-label={`2D venue floor plan (${widthMeters}m by ${depthMeters}m)`}
                viewBox={`0 0 ${widthMeters} ${depthMeters}`}
                onPointerMove={handleSvgPointerMove}
                onPointerUp={() => setDrag2D(null)}
                onPointerCancel={() => setDrag2D(null)}
                className="h-full w-full touch-none select-none rounded border border-border bg-card"
              >
                <defs>
                  <pattern id="twin-grid" width="1" height="1" patternUnits="userSpaceOnUse">
                    <path
                      d="M 1 0 L 0 0 0 1"
                      fill="none"
                      stroke={isDark ? '#1F242D' : '#E7E3DA'}
                      strokeWidth={0.05}
                    />
                  </pattern>
                </defs>
                <rect width={widthMeters} height={depthMeters} fill="url(#twin-grid)" />
                {elements.map((el) => {
                  const isSelected = selectedId === el.id;
                  const isOverlapping = analysis.overlappingIds.has(el.id);
                  const strokeColor = isOverlapping
                    ? isDark
                      ? '#EF7777'
                      : '#B84A44'
                    : isSelected
                      ? isDark
                        ? '#F5F5F5'
                        : '#292824'
                      : elementColors[el.type];
                  return (
                    <g
                      key={el.id}
                      role="button"
                      tabIndex={0}
                      aria-label={`Move ${el.label} (${el.type.replace('_', ' ')}) at ${el.x}m, ${el.y}m`}
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        setSelectedId(el.id);
                        if (!svgRef.current) return;
                        const rect = svgRef.current.getBoundingClientRect();
                        const pointer = svgClientToMeters(
                          e.clientX,
                          e.clientY,
                          rect,
                          widthMeters,
                          depthMeters
                        );
                        setDrag2D({
                          id: el.id,
                          offsetX: pointer.x - el.x,
                          offsetY: pointer.y - el.y,
                        });
                        e.currentTarget.setPointerCapture?.(e.pointerId);
                      }}
                      onClick={() => setSelectedId(el.id)}
                      onKeyDown={(e) => handleElementKeyDown(e, el)}
                      className={`focus:outline-none ${drag2D?.id === el.id ? 'cursor-grabbing' : 'cursor-grab'}`}
                    >
                      <rect
                        x={el.x - el.width / 2}
                        y={el.y - el.depth / 2}
                        width={el.width}
                        height={el.depth}
                        fill={elementColors[el.type]}
                        fillOpacity={isSelected ? 0.42 : 0.24}
                        stroke={strokeColor}
                        strokeWidth={isSelected || isOverlapping ? 0.25 : 0.15}
                        strokeDasharray={isOverlapping ? '0.4 0.25' : undefined}
                      />
                      <text
                        x={el.x}
                        y={el.y}
                        textAnchor="middle"
                        dominantBaseline="middle"
                        fill={isDark ? '#F5F5F5' : '#292824'}
                        fontSize={0.85}
                        pointerEvents="none"
                      >
                        {el.label}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
          )}
        </div>

        {/* Element Inspector & Add Controls */}
        <div className="space-y-4 rounded-md border border-border bg-card p-4 text-xs shadow-card">
          <div>
            <div className="mb-1 font-semibold text-primaryText">Add Venue Element</div>
            <p className="mb-2 text-[11px] text-mutedText">
              Click to add or drag directly onto the floor plan.
            </p>
            <div className="flex flex-wrap gap-1.5">
              {ELEMENT_TYPES.map((t) => (
                <button
                  key={t}
                  type="button"
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer?.setData('application/x-threeshots-element', t);
                    e.dataTransfer?.setData('text/plain', t);
                  }}
                  onClick={() => addElementAt(t)}
                  className="inline-flex cursor-grab items-center gap-1 rounded border border-border bg-surface px-2 py-1 text-[11px] text-secondaryText hover:text-primaryText active:cursor-grabbing"
                >
                  <Plus className="h-3 w-3" aria-hidden="true" />
                  {t.replace('_', ' ')}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 border-t border-border pt-3">
            <div>
              <label htmlFor="twin-width" className="mb-1 block text-mutedText">
                Venue Width (m)
              </label>
              <input
                id="twin-width"
                type="number"
                min={5}
                max={200}
                value={widthMeters}
                onChange={(e) => {
                  setWidthMeters(Number(e.target.value));
                  setHasUnsavedChanges(true);
                }}
                className="w-full rounded border border-border bg-inputBg px-2 py-1.5 font-mono"
              />
            </div>
            <div>
              <label htmlFor="twin-depth" className="mb-1 block text-mutedText">
                Venue Depth (m)
              </label>
              <input
                id="twin-depth"
                type="number"
                min={5}
                max={200}
                value={depthMeters}
                onChange={(e) => {
                  setDepthMeters(Number(e.target.value));
                  setHasUnsavedChanges(true);
                }}
                className="w-full rounded border border-border bg-inputBg px-2 py-1.5 font-mono"
              />
            </div>
          </div>

          {selected ? (
            <div className="space-y-2.5 border-t border-border pt-3">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-primaryText">Edit: {selected.label}</span>
                <button
                  type="button"
                  aria-label={`Remove ${selected.label}`}
                  onClick={() => {
                    setElements((prev) => prev.filter((el) => el.id !== selected.id));
                    setSelectedId(null);
                    setHasUnsavedChanges(true);
                  }}
                  className="text-danger"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
              <input
                aria-label="Element label"
                value={selected.label}
                onChange={(e) => updateSelected({ label: e.target.value })}
                className="w-full rounded border border-border bg-inputBg px-2.5 py-1.5"
              />
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="twin-el-x" className="text-[10px] text-mutedText">
                    X (m)
                  </label>
                  <input
                    id="twin-el-x"
                    type="number"
                    step={0.5}
                    value={selected.x}
                    onChange={(e) => updateSelected({ x: Number(e.target.value) })}
                    className="w-full rounded border border-border bg-inputBg px-2 py-1 font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="twin-el-y" className="text-[10px] text-mutedText">
                    Y (m)
                  </label>
                  <input
                    id="twin-el-y"
                    type="number"
                    step={0.5}
                    value={selected.y}
                    onChange={(e) => updateSelected({ y: Number(e.target.value) })}
                    className="w-full rounded border border-border bg-inputBg px-2 py-1 font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="twin-el-w" className="text-[10px] text-mutedText">
                    Width (m)
                  </label>
                  <input
                    id="twin-el-w"
                    type="number"
                    min={1}
                    value={selected.width}
                    onChange={(e) => updateSelected({ width: Number(e.target.value) })}
                    className="w-full rounded border border-border bg-inputBg px-2 py-1 font-mono"
                  />
                </div>
                <div>
                  <label htmlFor="twin-el-d" className="text-[10px] text-mutedText">
                    Depth (m)
                  </label>
                  <input
                    id="twin-el-d"
                    type="number"
                    min={1}
                    value={selected.depth}
                    onChange={(e) => updateSelected({ depth: Number(e.target.value) })}
                    className="w-full rounded border border-border bg-inputBg px-2 py-1 font-mono"
                  />
                </div>
              </div>
              {selected.type === 'seating' && (
                <div>
                  <label htmlFor="twin-el-cap" className="text-[10px] text-mutedText">
                    Seating Capacity
                  </label>
                  <input
                    id="twin-el-cap"
                    type="number"
                    min={0}
                    value={selected.capacity || 0}
                    onChange={(e) => updateSelected({ capacity: Number(e.target.value) })}
                    className="w-full rounded border border-border bg-inputBg px-2 py-1 font-mono"
                  />
                </div>
              )}
            </div>
          ) : (
            <p className="border-t border-border pt-3 text-mutedText">
              Drag any element in 2D/3D, or click to inspect and resize it.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
