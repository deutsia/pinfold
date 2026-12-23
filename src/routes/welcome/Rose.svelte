<script lang="ts">
	/** The rose of the launcher icon as a print with its corner folded, the sign of a saved picture. */
</script>

<div class="print" aria-hidden="true">
	<div class="paper">
		<svg viewBox="70 50 148 188" fill="none" stroke-width="4" stroke-linecap="round" stroke-linejoin="round">
			<path
				class="stem"
				d="M144,143.68 C149.52,164.46 147.90,182.33 138.97,205.06 C136.53,211.56 136.20,218.05 136.20,224.55 M138.15,206.69 C137.34,195.32 133.28,190.45 126.79,186.39 C110.55,188.82 99.18,179.08 92.68,164.46 C112.17,162.84 131.66,167.71 126.79,186.39 M138.97,205.06 C144.65,195.32 151.15,190.45 158.45,187.20 C157.64,170.96 170.63,167.71 191.75,163.65 C188.50,180.70 178.75,190.45 158.45,187.20"
			/>
			<path
				d="M106.49,123.05 C96.74,111.68 95.93,99.50 101.29,88.13 C104.86,75.95 109.73,70.60 119.48,71.08 C127.60,71.57 131.66,71.89 137.34,67.83 C143.84,62.15 150.33,62.15 156.83,67.35 C163.33,71.57 170.63,71.89 173.88,83.26 C180.38,98.69 170.63,106 159.27,107.95 C151.15,109.57 147.09,111.68 142.70,117.37 M142.70,117.37 C128.41,109.25 122.73,101.13 123.54,93.01 C124.84,81.64 134.91,77.58 144.65,78.72 C155.21,80.01 160.56,86.51 157.64,94.63 C154.39,103.56 137.34,103.56 137.34,94.96 C137.83,89.76 143.84,88.95 147.09,91.71 M99.18,94.96 C86.51,98.20 82.94,106 87.48,112.17 C91.87,118.18 99.18,120.94 106.49,123.05 M175.18,85.70 C181.19,77.58 192.56,80.01 197.43,90.57 C202.30,104.37 193.37,116.55 175.51,125.49"
			/>
			<path
				d="M115.42,99.50 C115.42,118.99 126.79,120.61 139.78,127.92 M171.45,116.55 C167.39,128.73 159.27,139.29 144,143.68 M106.49,123.05 C94.31,119.80 84.56,123.86 84.89,132.79 C85.86,141.73 99.18,136.53 108.11,142.54 C115.42,147.41 117.85,154.72 130.03,154.39 C139.78,153.91 144,149.03 144,143.68 C142.21,130.36 121.91,127.92 106.49,123.05 Z M144,143.68 C164.14,140.10 169.01,133.61 175.51,126.30 C182.81,119.80 192.56,114.12 199.87,119.32 C206.36,125.49 202.30,132.79 194.18,135.23 C182.81,138.48 180.38,140.10 173.88,146.60 C165.76,153.91 154.39,152.28 144,143.68 Z"
			/>
		</svg>
	</div>
	<span class="flap"></span>
</div>

<style>
	.print {
		position: relative;
		/* Smaller on short screens, so that Start stays in view. */
		width: clamp(96px, 19dvh, 148px);
		aspect-ratio: 148 / 184;
		--fold: 28px;
	}
	.paper {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		border-radius: 6px;
		background: var(--sunk);
		clip-path: polygon(0 0, calc(100% - var(--fold)) 0, 100% var(--fold), 100% 100%, 0 100%);
		animation: cut 420ms 260ms var(--ease-out) backwards;
	}
	svg {
		width: 86%;
		height: 90%;
		stroke: var(--accent);
	}
	.stem {
		stroke: var(--ink-2);
	}
	.flap {
		position: absolute;
		top: 0;
		right: 0;
		width: var(--fold);
		height: var(--fold);
		border-radius: 0 0 0 4px;
		background: var(--accent);
		clip-path: polygon(0 0, 100% 100%, 0 100%);
		transform-origin: top right;
		animation: fold 420ms 260ms var(--ease-out) backwards;
	}
	@keyframes cut {
		from {
			clip-path: polygon(0 0, 100% 0, 100% 0, 100% 100%, 0 100%);
		}
	}
	@keyframes fold {
		from {
			transform: scale(0);
		}
	}
	:global([data-motion='reduced']) :is(.paper, .flap) {
		animation: none;
	}
	@media (prefers-reduced-motion: reduce) {
		.paper,
		.flap {
			animation: none;
		}
	}
</style>
