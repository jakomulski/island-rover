"""Builds every game model and exports them as one GLB. Run: npm run models
Each asset is one mesh with painted vertex colours and a shared material, so it costs one draw call."""
import math, os, random
import bpy
from mathutils import Vector

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
bpy.ops.wm.read_homefile(use_empty=True, use_factory_startup=True)
random.seed(4)
parts = []


def lin(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return [x / 12.92 if x < .04045 else ((x + .055) / 1.055) ** 2.4 for x in c]


def paint(o, color, shade=.25):
    """Flat colour, darker towards the bottom of the part."""
    me = o.data
    a = me.color_attributes.new("Color", "FLOAT_COLOR", "CORNER")
    z = [v.co.z for v in me.vertices]
    lo, hi = min(z), max(z)
    c = lin(color)
    for l in me.loops:
        k = 1 - shade * (1 - (me.vertices[l.vertex_index].co.z - lo) / ((hi - lo) or 1))
        a.data[l.index].color = (c[0] * k, c[1] * k, c[2] * k, 1)


def done(color, bevel=0, shade=.25, smooth=True, segs=2):
    o = bpy.context.object
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if bevel:
        m = o.modifiers.new("b", "BEVEL"); m.width = bevel; m.segments = segs; m.limit_method = "ANGLE"
        bpy.ops.object.modifier_apply(modifier="b")
    if smooth:
        bpy.ops.object.shade_smooth_by_angle(angle=math.radians(40))
    paint(o, color, shade)
    parts.append(o)
    return o


def box(loc, size, color, bevel=.04, rot=(0, 0, 0), taper=None, shade=.25):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    o = bpy.context.object
    o.scale = size
    if taper:  # (x, y) scale of the top face
        for v in o.data.vertices:
            if v.co.z > 0:
                v.co.x *= taper[0]; v.co.y *= taper[1]
    return done(color, bevel, shade)


def cyl(loc, r, d, color, rot=(0, 0, 0), bevel=0, n=20, r2=None, shade=.25):
    bpy.ops.mesh.primitive_cone_add(vertices=n, radius1=r, radius2=r if r2 is None else r2, depth=d, location=loc, rotation=rot)
    return done(color, bevel, shade)


def tube(a, b, r, color):
    a, b = Vector(a), Vector(b)
    d = b - a
    return cyl((a + b) / 2, r, d.length + r, color, d.to_track_quat("Z", "Y").to_euler(), n=10)


mat = bpy.data.materials.new("kit")
mat.use_nodes = True
bs = mat.node_tree.nodes["Principled BSDF"]
bs.inputs["Roughness"].default_value = .55
bs.inputs["Metallic"].default_value = 0
vc = mat.node_tree.nodes.new("ShaderNodeVertexColor"); vc.layer_name = "Color"
mat.node_tree.links.new(vc.outputs["Color"], bs.inputs["Base Color"])


def finish(name):
    bpy.ops.object.select_all(action="DESELECT")
    for p in parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    if len(parts) > 1:
        bpy.ops.object.join()
    o = bpy.context.object
    o.name = o.data.name = name
    o.data.materials.clear(); o.data.materials.append(mat)
    bpy.context.scene.cursor.location = (0, 0, 0)
    bpy.ops.object.origin_set(type="ORIGIN_CURSOR")
    print("MODEL", name, sum(len(p.vertices) - 2 for p in o.data.polygons), "tris")
    parts.clear()


ORANGE, CREAM, DARK, STEEL = "f26b21", "fff1d6", "23282b", "a9b4b5"
# ---- buggy: faces -Y in Blender, which is +Z in the game; origin at the chassis centre
box((0, 0, -.05), (1.25, 2.9, .28), DARK, .06)
box((0, -1.02, .2), (1.2, 1.0, .34), ORANGE, .1, taper=(.82, .86))
box((0, -1.02, .365), (.26, .84, .05), CREAM, .02, taper=(.8, .95))
box((0, .12, .16), (1.42, 1.35, .3), ORANGE, .09)
box((0, 1.05, .26), (1.16, .85, .42), ORANGE, .1, taper=(.88, .8))
box((0, .12, .3), (1.08, 1.1, .1), DARK, .03)
for s in (-1, 1):
    box((s * .28, .28, .44), (.42, .46, .14), CREAM, .05)
    box((s * .28, .55, .72), (.42, .13, .58), CREAM, .05, rot=(-.16, 0, 0))
    tube((s * .6, -.5, .32), (s * .52, -.12, 1.16), .045, DARK)
    tube((s * .52, -.12, 1.16), (s * .52, .66, 1.16), .045, DARK)
    tube((s * .52, .66, 1.16), (s * .58, 1.25, .4), .045, DARK)
    cyl((s * .38, -1.53, .22), .14, .1, "fff8c9", (math.pi / 2, 0, 0), .02, shade=0)
    cyl((s * .38, -1.5, .22), .175, .1, STEEL, (math.pi / 2, 0, 0), .02)
    box((s * .42, 1.49, .28), (.24, .06, .12), "e5242a", .02, shade=0)
    box((s * .74, -.98, .33), (.42, .86, .08), CREAM, .035)
    box((s * .76, .98, .36), (.46, .92, .08), CREAM, .035)
    tube((s * .5, -.98, -.02), (s * .8, -.98, -.08), .05, STEEL)
    tube((s * .5, .98, -.02), (s * .8, .98, -.08), .05, STEEL)
    tube((s * .25, 1.35, .05), (s * .25, 1.62, .1), .06, STEEL)
tube((-.52, -.12, 1.16), (.52, -.12, 1.16), .045, DARK)
tube((-.52, .66, 1.16), (.52, .66, 1.16), .045, DARK)
box((0, .27, 1.2), (1.08, .86, .05), ORANGE, .02)
tube((-.55, -1.62, .02), (.55, -1.62, .02), .07, STEEL)
box((0, -1.55, .04), (.9, .12, .2), DARK, .03)
for x in (-.33, -.11, .11, .33):
    cyl((x, -.17, 1.27), .085, .09, "fff8c9", (math.pi / 2, 0, 0), .015, n=14, shade=0)
bpy.ops.mesh.primitive_torus_add(major_radius=.17, minor_radius=.025, major_segments=20, minor_segments=8, location=(-.28, -.18, .58), rotation=(1.1, 0, 0)); done(DARK)
bpy.ops.mesh.primitive_torus_add(major_radius=.27, minor_radius=.12, major_segments=24, minor_segments=10, location=(0, 1.2, .62), rotation=(.35, 0, 0)); done(DARK)
cyl((0, 1.2, .62), .17, .12, CREAM, (.35, 0, 0), .02)
finish("buggy")

# ---- wheel: axle along X
R = (0, math.pi / 2, 0)
cyl((0, 0, 0), .42, .34, DARK, R, .07, n=28, shade=0)
for i in range(14):
    a = i / 14 * math.tau
    box((0, math.cos(a) * .415, math.sin(a) * .415), (.33, .07, .07), "343b3e", .015, rot=(a, 0, 0), shade=0)
for s in (-1, 1):
    cyl((s * .165, 0, 0), .23, .03, CREAM, R, .01, n=20, shade=0)
    cyl((s * .185, 0, 0), .08, .04, ORANGE, R, .01, n=12, shade=0)
    for i in range(5):
        a = i / 5 * math.tau
        cyl((s * .182, math.cos(a) * .15, math.sin(a) * .15), .028, .02, DARK, R, n=8, shade=0)
finish("wheel")


# ---- palm
def palm(name, h, lean, fronds):
    prev = Vector((0, 0, -.5)); n = 8
    for i in range(n):
        t = (i + 1) / n
        p = Vector((lean * t * t, 0, h * t))
        d = p - prev
        cyl((prev + p) / 2, .25 - .12 * t, d.length * 1.04, "a5713f" if i % 2 else "8d5c33", d.to_track_quat("Z", "Y").to_euler(), n=9, r2=.2 - .11 * t, shade=.1)
        prev = p
    for i in range(fronds):
        a = i / fronds * math.tau + random.uniform(-.15, .15)
        L = random.uniform(2.3, 2.9); droop = random.uniform(1.0, 1.7); seg = 7
        vs, fs = [], []
        for j in range(seg + 1):
            t = j / seg
            w = .48 * math.sin(math.pi * min(1, t * .92 + .1)) ** .7 * (1 if j % 2 else .72)
            r, z = L * t, .75 * math.sin(t * 1.9) - droop * t * t
            for s, dz in ((-w, -.16), (0, 0), (w, -.16)):
                vs.append((r * math.cos(a) - s * math.sin(a) + prev.x, r * math.sin(a) + s * math.cos(a), z + dz + prev.z))
        for j in range(seg):
            for k in (0, 1):
                q = j * 3 + k
                fs += [(q, q + 3, q + 4, q + 1), (q + 1, q + 4, q + 3, q)]
        # two-sided: separate back faces
        vs2 = [(x, y, z - .03) for x, y, z in vs]
        me = bpy.data.meshes.new("f")
        front = [f for f in fs[::2]]
        back = [tuple(i2 + len(vs) for i2 in f) for f in fs[1::2]]
        me.from_pydata(vs + vs2, [], front + back)
        o = bpy.data.objects.new("f", me); bpy.context.collection.objects.link(o)
        bpy.ops.object.select_all(action="DESELECT"); o.select_set(True); bpy.context.view_layer.objects.active = o
        done(random.choice(("3f9b46", "57b34a", "2f8a4a")), shade=.45)
    for a in (0, 2.1, 4.2):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=7, radius=.17, location=(prev.x + .24 * math.cos(a), .24 * math.sin(a), prev.z - .18)); done("6b4226")
    finish(name)


palm("palm_a", 5.2, 1.1, 9)
palm("palm_b", 3.9, -.7, 8)


# ---- rocks, bush, cloud: jittered icospheres
def blob(loc, scale, color, sub, jitter, smooth, shade=.4):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=sub, radius=1, location=loc)
    o = bpy.context.object
    for v in o.data.vertices:
        v.co *= 1 + random.uniform(-jitter, jitter)
    o.scale = scale
    done(color, shade=shade, smooth=False)
    if smooth:
        bpy.ops.object.shade_smooth()


blob((0, 0, .35), (1.2, 1, .95), "8f8a86", 2, .12, False)
blob((.95, .35, .1), (.6, .55, .5), "a19a92", 2, .12, False)
finish("rock")
for p, s, c in (((0, 0, .35), .7, "3d8f45"), ((.55, .2, .25), .5, "56a84a"), ((-.45, .3, .2), .48, "4a9c47"), ((.1, -.45, .2), .45, "63b552")):
    blob(p, (s, s, s * .85), c, 2, .1, False)
finish("bush")
for p, s in (((0, 0, 0), 1.5), ((1.6, .2, -.15), 1.1), ((-1.6, -.1, -.2), 1.15), ((.6, .5, .6), 1.05), ((2.6, 0, -.4), .65)):
    blob(p, (s * 1.2, s, s * .75), "ffffff", 3, .02, True, .12)
finish("cloud")

# ---- crate, 1.2 m
box((0, 0, 0), (1.1, 1.1, 1.1), "b9814a", .02)
for ax in range(3):
    for a in (-1, 1):
        for b in (-1, 1):
            loc = [a * .53, b * .53]; loc.insert(ax, 0)
            size = [.16, .16]; size.insert(ax, 1.2)
            box(loc, size, "e0aa66", .02, shade=.1)
finish("crate")

# ---- crystal
cyl((0, 0, .55), .42, .9, "18d5c8", n=6, r2=0, shade=.5)
cyl((0, 0, -.25), .42, .7, "18d5c8", (math.pi, 0, 0), n=6, r2=0, shade=.5)
for p in parts:
    for f in p.data.polygons:
        f.use_smooth = False
finish("crystal")

# ---- jump ramp, rises towards +Z in the game
me = bpy.data.meshes.new("r")
W, L, H = 2.2, 3.2, 1.5
me.from_pydata([(-W, L, -1), (W, L, -1), (W, -L, -1), (-W, -L, -1), (-W, L, 0), (W, L, 0), (W, -L, H), (-W, -L, H)], [],
               [(3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (2, 3, 7, 6), (1, 2, 6, 5), (3, 0, 4, 7)])
o = bpy.data.objects.new("r", me); bpy.context.collection.objects.link(o)
bpy.ops.object.select_all(action="DESELECT"); o.select_set(True); bpy.context.view_layer.objects.active = o
done("fff1d6", .03, .2)
slope = math.atan2(H, 2 * L)
for i in range(4):
    t = -.7 + i * .45
    for s in (-1, 1):
        box((s * .62, -t * L, H / 2 + t * H / 2 + .02), (1.5, .32, .05), ORANGE, .01, rot=(-slope, 0, -s * .5), shade=0)
finish("ramp")

os.makedirs(ROOT + "/models", exist_ok=True)
bpy.ops.wm.save_as_mainfile(filepath=ROOT + "/models/kit.blend")
bpy.ops.export_scene.gltf(filepath=ROOT + "/src/kit.glb", export_vertex_color="ACTIVE", export_texcoords=False, export_animations=False, export_yup=True)
print("GLB", os.path.getsize(ROOT + "/src/kit.glb"))

# ---- contact sheet for checking the models
sc = bpy.context.scene
x = 0
for o in [o for o in sc.objects if o.type == "MESH"]:
    w = max(o.dimensions.x, 1.5); o.location = (x + w / 2, 0, 0); x += w + .8
    if o.name in ("buggy",): o.rotation_euler = (0, 0, .7)
cam = bpy.data.objects.new("c", bpy.data.cameras.new("c")); sc.collection.objects.link(cam); sc.camera = cam
cam.data.type = "ORTHO"; cam.data.ortho_scale = x + 1; cam.location = (x / 2, -30, 14); cam.rotation_euler = (math.radians(67), 0, 0)
sun = bpy.data.objects.new("s", bpy.data.lights.new("s", "SUN")); sun.data.energy = 4; sun.rotation_euler = (.7, .4, 0); sc.collection.objects.link(sun)
w = bpy.data.worlds.new("w"); w.use_nodes = True; w.node_tree.nodes["Background"].inputs[0].default_value = (.5, .7, .8, 1); sc.world = w
sc.render.engine = "BLENDER_EEVEE"; sc.view_settings.view_transform = "Standard"
sc.render.resolution_x = 1800; sc.render.resolution_y = 520; sc.render.filepath = os.environ.get("SHEET", "/tmp/kit.png")
bpy.ops.render.render(write_still=True)
