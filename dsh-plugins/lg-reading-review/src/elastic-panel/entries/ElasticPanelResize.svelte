<script lang="ts">
  import { onMount } from 'svelte'
  import { panelLifecycle } from '../motion-runtime'
  export let height: number|string|undefined=undefined
  export let reducedMotion: boolean|undefined=undefined
  export let label: string|undefined=undefined
  let host: HTMLDivElement
  const instance=panelLifecycle()
  $: instance.update({height,reducedMotion,label})
  onMount(()=>{instance.mount(host);return instance.destroy})
</script>
<div bind:this={host}></div>
