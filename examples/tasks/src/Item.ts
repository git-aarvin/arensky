import { html } from "@arensky/server";

export interface ItemProps {
	item: any;
	onToggle: (e: any) => void;
	onRemove: (e: any) => void;
	onEdit: (e: any) => void;
	onEditKey: (e: any) => void;
	onCommit: (e: any) => void;
}

export function Item({
	item,
	onToggle,
	onRemove,
	onEdit,
	onEditKey,
	onCommit,
}: ItemProps) {
	return html`
		<li class=${item.rowClass} data-id=${item.id}>
			<div class="view">
				<input class="toggle" type="checkbox" checked=${item.completed} data-id=${item.id} onChange=${onToggle} />
				<label data-id=${item.id} onDblClick=${onEdit}>${item.title}</label>
				<button class="destroy" data-id=${item.id} onClick=${onRemove} aria-label="Delete">×</button>
			</div>
			<input class="edit" value=${item.title} data-id=${item.id} onKeyDown=${onEditKey} onBlur=${onCommit} />
		</li>
	`;
}
