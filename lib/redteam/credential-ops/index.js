/**
 * 凭据与远程控制聚合出口（Phase 4.2）
 *
 * 凭据攻击选型 + 横向方法选型 + 远程通道规划。全部纯规划。
 */

export { CREDENTIAL_MATERIALS, CREDENTIAL_TECHNIQUES, listCredentialTechniques, planCredentialAttack } from './credential-kit.js'
export { LATERAL_METHODS, listLateralMethods, planLateral } from './lateral-kit.js'
export { REMOTE_CHANNELS, listRemoteChannels, planRemoteControl } from './remote-control-plan.js'
