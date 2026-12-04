<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref, watchEffect } from 'vue'
import { panelLifecycle } from '../motion-runtime'
const props=withDefaults(defineProps<{height?:number|string;reducedMotion?:boolean;label?:string}>(),{reducedMotion:undefined})
const host=ref<HTMLElement>()
const instance=panelLifecycle()
watchEffect(()=>instance.update({height:props.height,reducedMotion:props.reducedMotion,label:props.label}))
onMounted(()=>instance.mount(host.value!))
onBeforeUnmount(instance.destroy)
</script>
<template><div ref="host"></div></template>
