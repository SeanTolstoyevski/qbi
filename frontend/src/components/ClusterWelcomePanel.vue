<script setup>
import { useId } from "vue";
import { useStore } from "../store.js";
import { useClusters, envMeta, clusterDisplayName } from "../useClusters.js";

const emit = defineEmits(["manage"]);

const headingId = `welcome-clusters-heading-${useId()}`;
const { state } = useStore();
const { switchCluster, addKubeconfigFiles } = useClusters();
</script>

<template>
  <section
    class="cluster-welcome card"
    style="max-width: 44rem"
    :aria-labelledby="headingId"
  >
    <div class="card-body">
      <div
        class="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-2"
      >
        <h3 :id="headingId" class="h6 mb-0">
          {{
            state.clusters.length
              ? "Connect to a cluster"
              : "No cluster connected"
          }}
        </h3>
        <div class="d-flex gap-2">
          <button
            type="button"
            class="btn btn-sm btn-outline-primary"
            @click="addKubeconfigFiles"
          >
            <i class="bi bi-file-earmark-plus me-1" aria-hidden="true"></i>
            Add kubeconfig…
          </button>
          <button
            v-if="state.clusters.length"
            type="button"
            class="btn btn-sm btn-outline-secondary"
            @click="emit('manage')"
          >
            Manage clusters
          </button>
        </div>
      </div>

      <p v-if="!state.clusters.length" class="text-body-secondary small mb-0">
        No readable kubeconfig was found. Add one or more kubeconfig
        <code>.yml</code> / <code>.yaml</code> files with
        <strong>Add kubeconfig…</strong> to connect to your clusters.
      </p>

      <template v-else>
        <p class="text-body-secondary small mb-3">
          Choose a cluster below or switch anytime from the header bar
          (<kbd>Ctrl+K</kbd>).
        </p>

        <ul class="list-group">
          <li
            v-for="c in state.clusters"
            :key="c.id"
            class="list-group-item d-flex flex-wrap align-items-center justify-content-between gap-2"
          >
            <div class="min-w-0">
              <div class="d-flex flex-wrap align-items-center gap-2">
                <strong>{{ clusterDisplayName(c) }}</strong>
                <span
                  v-if="envMeta(c.environment)"
                  class="badge"
                  :class="envMeta(c.environment).badgeClass"
                  >{{ envMeta(c.environment).label }}</span
                >
                <span v-if="c.connected" class="badge text-bg-success"
                  >Connected</span
                >
              </div>
              <div class="small text-body-secondary">
                <code>{{ c.sourceLabel }}</code>
                <template v-if="c.server"> · {{ c.server }}</template>
              </div>
            </div>

            <button
              type="button"
              class="btn btn-sm btn-primary"
              :disabled="!!state.switchingClusterId"
              @click="switchCluster(c.id)"
            >
              <span
                v-if="state.switchingClusterId === c.id"
                class="spinner-border spinner-border-sm me-1"
                aria-hidden="true"
              ></span>
              {{ c.connected ? "Switch" : "Connect"
              }}<span class="visually-hidden"
                >&nbsp;{{ clusterDisplayName(c) }}</span
              >
            </button>
          </li>
        </ul>
      </template>
    </div>
  </section>
</template>
