<script setup>
import { computed } from "vue";
import { formatAge, formatCreatedTooltip, parseTimestampMs } from "../age.js";

const props = defineProps({
  createdAt: { type: String, default: "" },
  clock: { type: Object, required: true },
});

const createdAtMs = computed(() => parseTimestampMs(props.createdAt));

const tooltip = computed(() =>
  createdAtMs.value !== null ? formatCreatedTooltip(createdAtMs.value) : "",
);

const displayAge = computed(() => {
  if (createdAtMs.value === null) {
    return "—";
  }
  return formatAge(createdAtMs.value, props.clock.now.value);
});
</script>

<template>
  <time
    v-if="createdAtMs !== null"
    :datetime="createdAt"
    :title="tooltip || undefined"
    >{{ displayAge }}</time
  >
  <span v-else>{{ displayAge }}</span>
</template>
