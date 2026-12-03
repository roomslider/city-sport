"use client";

import type { ReactNode } from "react";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  rectSortingStrategy,
  sortableKeyboardCoordinates,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import type { Product } from "@/lib/marketplace";

function SortableCard({ id, children }: { id: string; children: ReactNode }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  return <div
    ref={setNodeRef}
    style={{ transform: CSS.Transform.toString(transform), transition, zIndex: isDragging ? 20 : undefined }}
    className={isDragging ? "cs-sortable-card dragging" : "cs-sortable-card"}
  >
    <button type="button" className="cs-drag-handle" aria-label="Drag to reorder" {...attributes} {...listeners}>⠿</button>
    {children}
  </div>;
}

export default function AdminSortableGrid({
  groups,
  renderItem,
  onReorder,
}: {
  groups: Product[][];
  renderItem: (variants: Product[], index: number) => ReactNode;
  onReorder: (ids: string[]) => void;
}) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 450, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const ids = groups.map((variants) => variants[0].product_id || variants[0].id);
  const endDrag = (event: DragEndEvent) => {
    if (!event.over || event.active.id === event.over.id) return;
    const from = ids.indexOf(String(event.active.id));
    const to = ids.indexOf(String(event.over.id));
    if (from < 0 || to < 0) return;
    const next = [...ids];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    onReorder(next);
  };
  return <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={endDrag}>
    <SortableContext items={ids} strategy={rectSortingStrategy}>
      <div className="cs-product-grid cs-product-track">
        {groups.map((variants, index) => {
          const id = variants[0].product_id || variants[0].id;
          return <SortableCard key={id} id={id}>{renderItem(variants, index)}</SortableCard>;
        })}
      </div>
    </SortableContext>
  </DndContext>;
}
