<script setup>
import { ref, computed, watch, nextTick } from "vue";
import { Browser } from "@wailsio/runtime";
import { docs as defaultDocs } from "../docs.js";

const props = defineProps({
  docs: { type: Array, default: () => defaultDocs },
});

const activeId = ref(props.docs[0]?.id ?? "");
const tabRefs = {};
const docHeadingRef = ref(null);

watch(
  () => props.docs,
  (list) => {
    if (!list.some((d) => d.id === activeId.value)) {
      activeId.value = list[0]?.id ?? "";
    }
  },
);

const activeDoc = computed(
  () =>
    props.docs.find((d) => d.id === activeId.value) ?? props.docs[0] ?? null,
);

function setTabRef(id, el) {
  if (el) tabRefs[id] = el;
  else delete tabRefs[id];
}

function selectDoc(id) {
  activeId.value = id;
}

function onTabKeydown(e) {
  const list = props.docs;
  if (list.length < 2) return;
  const i = list.findIndex((d) => d.id === activeId.value);
  const current = i >= 0 ? i : 0;
  let next = null;

  switch (e.key) {
    case "ArrowRight":
      next = list[(current + 1) % list.length];
      break;
    case "ArrowLeft":
      next = list[(current - 1 + list.length) % list.length];
      break;
    case "Home":
      next = list[0];
      break;
    case "End":
      next = list[list.length - 1];
      break;
    default:
      return;
  }

  e.preventDefault();
  selectDoc(next.id);
  nextTick(() => tabRefs[next.id]?.focus());
}

function onArticleClick(e) {
  const link = e.target.closest("a[href]");
  if (!link) return;

  const docLink = link.dataset.docLink;
  if (docLink) {
    const target = props.docs.find((d) => d.id === docLink);
    if (target) {
      e.preventDefault();
      selectDoc(target.id);
      nextTick(() => docHeadingRef.value?.focus());
    }
    return;
  }

  const href = link.getAttribute("href") || "";
  if (/^https?:\/\//i.test(href)) {
    try {
      Browser.OpenURL(href)?.catch?.(() => {});
      e.preventDefault();
    } catch {
      /* no Wails shell: let the anchor navigate normally */
    }
  }
}
</script>

<template>
  <p v-if="!docs.length" class="text-body-secondary" role="status">
    No documentation available.
  </p>

  <template v-else-if="docs.length > 1">
    <ul
      class="nav nav-tabs mb-3"
      role="tablist"
      aria-label="Help topics"
      @keydown="onTabKeydown"
    >
      <li
        v-for="doc in docs"
        :key="doc.id"
        class="nav-item"
        role="presentation"
      >
        <button
          :id="`help-tab-${doc.id}`"
          :ref="(el) => setTabRef(doc.id, el)"
          type="button"
          class="nav-link"
          :class="{ active: activeDoc?.id === doc.id }"
          role="tab"
          :tabindex="activeDoc?.id === doc.id ? 0 : -1"
          :aria-selected="activeDoc?.id === doc.id"
          :aria-controls="`help-panel-${doc.id}`"
          @click="selectDoc(doc.id)"
        >
          {{ doc.title }}
        </button>
      </li>
    </ul>

    <div
      v-if="activeDoc"
      :id="`help-panel-${activeDoc.id}`"
      role="tabpanel"
      :aria-labelledby="`help-tab-${activeDoc.id}`"
    >
      <article class="qbi-doc" @click="onArticleClick">
        <h3 ref="docHeadingRef" class="h4 mb-3" tabindex="-1">
          {{ activeDoc.title }}
        </h3>
        <!-- eslint-disable-next-line vue/no-v-html -->
        <div v-html="activeDoc.html"></div>
      </article>
    </div>
  </template>

  <article v-else-if="activeDoc" class="qbi-doc" @click="onArticleClick">
    <h3 ref="docHeadingRef" class="h4 mb-3" tabindex="-1">
      {{ activeDoc.title }}
    </h3>
    <!-- eslint-disable-next-line vue/no-v-html -->
    <div v-html="activeDoc.html"></div>
  </article>
</template>
