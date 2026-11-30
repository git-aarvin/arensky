import { html, When } from "@arensky/server";

export interface FooterProps {
	activeCount: () => number;
	itemWord: () => string;
	hasCompleted: () => boolean;
	filterAllClass: () => string;
	filterActiveClass: () => string;
	filterCompletedClass: () => string;
	onFilterAll: () => void;
	onFilterActive: () => void;
	onFilterCompleted: () => void;
	onClear: () => void;
}

export function Footer({
	activeCount,
	itemWord,
	hasCompleted,
	filterAllClass,
	filterActiveClass,
	filterCompletedClass,
	onFilterAll,
	onFilterActive,
	onFilterCompleted,
	onClear,
}: FooterProps) {
	return html`
		<footer class="footer">
			<span class="todo-count"><strong>${activeCount}</strong>${itemWord}</span>
			<ul class="filters">
				<li><a href="#/" className=${filterAllClass} onClick=${onFilterAll}>All</a></li>
				<li><a href="#/active" className=${filterActiveClass} onClick=${onFilterActive}>Active</a></li>
				<li><a href="#/completed" className=${filterCompletedClass} onClick=${onFilterCompleted}>Completed</a></li>
			</ul>
			<${When} condition=${hasCompleted}>
				<button class="clear-completed" onClick=${onClear}>Clear completed</button>
			</${When}>
		</footer>
	`;
}
