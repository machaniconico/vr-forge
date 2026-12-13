export const fogShader = `Shader "VR Forge/Sample Sea Fog"
{
    Properties
    {
        _WaterColor ("Water", Color) = (0.05, 0.18, 0.22, 1)
        _FoamColor ("Foam", Color) = (0.65, 0.78, 0.81, 1)
        _FogColor ("Distance fog", Color) = (0.36, 0.48, 0.54, 1)
        _FogDensity ("Fog per meter", Range(0, 0.2)) = 0.04
    }
    SubShader
    {
        Tags { "RenderPipeline"="UniversalPipeline" "RenderType"="Opaque" }
        Pass
        {
            Tags { "LightMode"="SRPDefaultUnlit" }
            HLSLPROGRAM
            #pragma vertex Vert
            #pragma fragment Frag
            #pragma multi_compile_instancing
            #include "Packages/com.unity.render-pipelines.universal/ShaderLibrary/Core.hlsl"

            CBUFFER_START(UnityPerMaterial)
                half4 _WaterColor;
                half4 _FoamColor;
                half4 _FogColor;
                float _FogDensity;
            CBUFFER_END

            struct Attributes
            {
                float3 positionOS : POSITION;
                UNITY_VERTEX_INPUT_INSTANCE_ID
            };

            struct Varyings
            {
                float4 positionCS : SV_POSITION;
                float3 positionWS : TEXCOORD0;
                UNITY_VERTEX_OUTPUT_STEREO
            };

            Varyings Vert(Attributes input)
            {
                Varyings output = (Varyings)0;
                UNITY_SETUP_INSTANCE_ID(input);
                UNITY_INITIALIZE_VERTEX_OUTPUT_STEREO(output);
                output.positionWS = TransformObjectToWorld(input.positionOS);
                output.positionCS = TransformWorldToHClip(output.positionWS);
                return output;
            }

            half4 Frag(Varyings input) : SV_Target
            {
                UNITY_SETUP_STEREO_EYE_INDEX_POST_VERTEX(input);
                const float3 sea = input.positionWS;
                float crest = sin(sea.x * 2.2 + sea.z * 1.7 + _Time.y * 0.8);
                float foam = smoothstep(0.8, 1.0, crest);
                half3 surface = lerp(_WaterColor.rgb, _FoamColor.rgb, foam);
                float distanceToEye = distance(GetCameraPositionWS(), sea);
                half fog = 1.0h - exp2(-max(0.0, _FogDensity) * distanceToEye);
                return half4(lerp(surface, _FogColor.rgb, fog), 1.0h);
            }
            ENDHLSL
        }
    }
}`

export const twoHandPose = `using UnityEngine;

// Save offsets against the primary hand when binding or switching hands.
[RequireComponent(typeof(Rigidbody))]
public sealed class TwoHandPropFollower : MonoBehaviour
{
    [SerializeField] Transform primary;
    [SerializeField] Transform support;
    [SerializeField] float positionGain = 18f;
    [SerializeField] float maxSpeed = 2.5f;
    [SerializeField] float maxAngularSpeed = 8f;

    Rigidbody body;
    Quaternion toolFromGrip;
    Vector3 gripLocalOffset;

    void Awake() => body = GetComponent<Rigidbody>();

    Quaternion GripRotation()
    {
        Vector3 between = support ? support.position - primary.position : Vector3.zero;
        Vector3 up = primary.up;
        if (between.sqrMagnitude < 0.0025f ||
            Vector3.Cross(between.normalized, up).sqrMagnitude < 0.01f)
            return primary.rotation;
        return Quaternion.LookRotation(between, up);
    }

    public void Bind(Transform mainHand, Transform supportHand)
    {
        primary = mainHand;
        support = supportHand;
        if (!primary) return;
        Quaternion inverseGrip = Quaternion.Inverse(GripRotation());
        toolFromGrip = inverseGrip * body.rotation;
        gripLocalOffset = inverseGrip * (body.position - primary.position);
    }

    public void Release()
    {
        primary = null;
        support = null;
    }

    void FixedUpdate()
    {
        if (!primary) return;
        Quaternion grip = GripRotation();
        Vector3 target = primary.position + grip * gripLocalOffset;
        Vector3 velocity = Vector3.ClampMagnitude((target - body.position) * positionGain, maxSpeed);
        if (velocity.sqrMagnitude > 0.0001f &&
            body.SweepTest(velocity.normalized, out RaycastHit hit,
                           velocity.magnitude * Time.fixedDeltaTime, QueryTriggerInteraction.Ignore))
            velocity = velocity.normalized * Mathf.Max(0f, hit.distance - 0.005f) / Time.fixedDeltaTime;

        body.linearVelocity = velocity;
        Quaternion next = grip * toolFromGrip;
        Quaternion start = body.rotation;
        if (Quaternion.Dot(start, next) < 0)
            next = new Quaternion(-next.x, -next.y, -next.z, -next.w);
        float step = 1f - Mathf.Exp(-20f * Time.fixedDeltaTime);
        Quaternion interpolated = Quaternion.Slerp(start, next, step);
        Quaternion delta = interpolated * Quaternion.Inverse(start);
        delta.ToAngleAxis(out float degrees, out Vector3 axis);
        float radians = Mathf.Min(180f, degrees) * Mathf.Deg2Rad;
        body.angularVelocity = radians < 0.0001f
            ? Vector3.zero
            : axis * Mathf.Min(radians / Time.fixedDeltaTime, maxAngularSpeed);
    }
}`

export const assetAudit = `import json
import re

import bpy

LOD_NAME = re.compile(r"(.+)_LOD(\\d+)$")
scene = bpy.context.scene
meters_per_unit = scene.unit_settings.scale_length
records = []
lod_groups = {}

for item in bpy.context.selected_objects:
    if item.type != "MESH":
        continue
    mesh = item.data
    mesh.calc_loop_triangles()
    triangles = len(mesh.loop_triangles)
    dimensions_m = [round(axis * meters_per_unit, 4) for axis in item.dimensions]
    issues = []
    if any(axis < 0 for axis in item.scale):
        issues.append("NEGATIVE_SCALE")
    if any(abs(axis - 1) > 0.001 for axis in item.scale):
        issues.append("UNAPPLIED_SCALE")
    if len(mesh.uv_layers) < 2 and not item.name.startswith("UCX_"):
        issues.append("MISSING_LIGHTMAP_UV")
    else:
        lightmap_uv = mesh.uv_layers[1] if len(mesh.uv_layers) >= 2 else None
        for loop in lightmap_uv.data if lightmap_uv is not None else ():
            if any(coord < 0 or coord > 1 for coord in loop.uv):
                issues.append("LIGHTMAP_UV_OUT_OF_BOUNDS")
                break
    match = LOD_NAME.fullmatch(item.name)
    if match:
        lod_groups.setdefault(match[1], []).append((int(match[2]), triangles))

    records.append({
        "object": item.name,
        "dimensions_m": dimensions_m,
        "triangles": triangles,
        "lightmap_uv_check": "verify overlap and padding in Unreal",
        "collision_mesh": item.name.startswith("UCX_"),
        "issues": issues
    })

lod_issues = {}
for name, levels in lod_groups.items():
    levels.sort()
    if [level for level, _ in levels] != list(range(len(levels))):
        lod_issues[name] = "MISSING_OR_DUPLICATE_LOD"
    elif any(right[1] >= left[1] for left, right in zip(levels, levels[1:])):
        lod_issues[name] = "LOD_TRIANGLE_COUNT_NOT_DECREASING"

print(json.dumps({
    "blender_version": bpy.app.version_string,
    "meters_per_unit": meters_per_unit,
    "assets": records,
    "lod_issues": lod_issues,
}, ensure_ascii=False, indent=2))`

export const oscBus = `// Cargo dependency: rosc. Use synthetic input in the sample.
use rosc::{encoder, OscMessage, OscPacket, OscType};
use std::io;
use std::net::UdpSocket;
use std::time::{Duration, Instant};

struct Latest {
    seq: u64,
    received: Instant,
    normalized: f32,
}

#[derive(Default)]
struct Output {
    latest: Option<Latest>,
    last_seq: Option<u64>,
    last_send: Option<Instant>,
    last_sent_level: Option<u64>,
    active: bool,
}

impl Output {
    fn receive(&mut self, seq: u64, normalized: f32, now: Instant) {
        if !normalized.is_finite() || self.last_seq.is_some_and(|last| seq <= last) {
            return;
        }
        self.last_seq = Some(seq);
        self.latest = Some(Latest { seq, received: now, normalized: normalized.clamp(0.0, 1.0) });
    }

    fn tick(&mut self, vrchat: &UdpSocket, haptics: &UdpSocket, now: Instant) -> io::Result<()> {
        let live = self.latest.as_ref().filter(|item|
            now.saturating_duration_since(item.received) < Duration::from_millis(250));
        if live.is_none() {
            if self.active {
                // The local haptic receiver should also enforce its own watchdog.
                send(haptics, "/haptics/level", 0.0)?;
                send(vrchat, "/avatar/parameters/ForgeLevel", 0.0)?;
                self.active = false;
            }
            return Ok(());
        }
        let item = live.unwrap();
        if self.last_sent_level == Some(item.seq) ||
            self.last_send.is_some_and(|at| now.saturating_duration_since(at) < Duration::from_millis(33))
        {
            return Ok(());
        }
        send(haptics, "/haptics/level", item.normalized)?;
        self.active = true;
        send(vrchat, "/avatar/parameters/ForgeLevel", item.normalized)?;
        self.last_send = Some(now);
        self.last_sent_level = Some(item.seq);
        Ok(())
    }
}

fn send(socket: &UdpSocket, address: &str, level: f32) -> io::Result<()> {
    let packet = OscPacket::Message(OscMessage {
        addr: address.into(), args: vec![OscType::Float(level)],
    });
    let bytes = encoder::encode(&packet).map_err(|err| io::Error::other(err.to_string()))?;
    socket.send(&bytes).map(|_| ())
}`
