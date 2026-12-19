# Builds assets/crowd.json: the audience members seen within 10 m (src/world/crowd.js).
#   body0/body1 + hands0/hands1: two poses (stick at head height; both hands up)
#   head0..head4: five hairstyles with a face
# Everyone faces -Y here (+Z in three.js), feet at the origin, metres. Vertex colour is tinted by the outfit (body) or
# the skin tone (hands, head); its alpha is how far that vertex follows the bobbing light stick (0 still, 1 the fist).
# Run: blender --background --python tools/crowd.py
import bpy, bmesh, json, math, os
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "assets", "crowd.json")
bpy.ops.wm.read_factory_settings(use_empty=True)

def obj(bm):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new("part"); bm.to_mesh(mesh); bm.free()
    o = bpy.data.objects.new("part", mesh); bpy.context.scene.collection.objects.link(o)
    return o

def skin(rings_of_points):
    bm = bmesh.new()
    rings = [[bm.verts.new(p) for p in ring] for ring in rings_of_points]
    for a, b in zip(rings, rings[1:]):
        for i in range(len(a)):
            j = (i + 1) % len(a); bm.faces.new((a[i], a[j], b[j], b[i]))
    bm.faces.new(rings[0][::-1]); bm.faces.new(rings[-1])
    return obj(bm)

def loft(rings, n):  # horizontal ellipses: (z, rx, ry, cx, cy)
    angles = [2 * math.pi * (i + .5) / n for i in range(n)]
    return skin([[(cx + rx * math.cos(a), cy + ry * math.sin(a), z) for a in angles] for z, rx, ry, cx, cy in rings])

def tube(points, n):  # round limb through (point, radius)
    at = [Vector(p) for p, _ in points]; rings = []
    for k, (_, r) in enumerate(points):
        along = (at[min(k + 1, len(at) - 1)] - at[max(k - 1, 0)]).normalized()
        u = along.cross(Vector((0, 1, .01))).normalized(); v = along.cross(u)
        rings.append([at[k] + (u * math.cos(2 * math.pi * i / n) + v * math.sin(2 * math.pi * i / n)) * r for i in range(n)])
    return skin(rings)

def ball(centre, size, u, v):
    bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=u, v_segments=v, radius=1)
    bmesh.ops.transform(bm, matrix=Matrix.Translation(centre) @ Matrix.Diagonal((*size, 1)), verts=bm.verts)
    return obj(bm)

def select(objs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]

def join(objs):
    select(objs); bpy.ops.object.join(); return objs[0]

def modify(o, kind, **settings):
    select([o]); m = o.modifiers.new(kind, kind)
    for key, value in settings.items(): setattr(m, key, value)
    bpy.ops.object.modifier_apply(modifier=m.name)

def paint(o, rgb, follow=0):
    layer = o.data.color_attributes.new("Color", "FLOAT_COLOR", "POINT")
    for i, v in enumerate(o.data.vertices): layer.data[i].color = (*rgb, follow(v.co) if callable(follow) else follow)
    return o

# Bodies -------------------------------------------------------------------------------------------------------------
# Arms: shoulder, elbow, wrist, fist centre, and how much the hand follows the stick.
RIGHT, LEFT = (-.165, .005, 1.305), (.165, .005, 1.305)
POSES = [
    [(RIGHT, (-.300, -.195, 1.205), (-.258, -.252, 1.420), (-.252, -.260, 1.452), 1), (LEFT, (.262, .020, 1.050), (.257, -.080, .805), (.256, -.092, .750), 0)],
    [(RIGHT, (-.325, -.125, 1.400), (-.255, -.185, 1.625), (-.248, -.190, 1.658), 1), (LEFT, (.310, -.170, 1.230), (.250, -.245, 1.440), (.243, -.252, 1.472), .7)],
]

def follow_arms(arms):
    def weight(p):
        best = (.095, 0)
        for shoulder, elbow, wrist, _, amount in arms:
            for start, end, w0, w1 in ((Vector(shoulder), Vector(elbow), -.15, .5), (Vector(elbow), Vector(wrist), .5, 1)):
                t = max(0, min(1, (p - start).dot(end - start) / (end - start).length_squared))
                best = min(best, ((p - start.lerp(end, t)).length, max(0, w0 + (w1 - w0) * t) * amount))
        return best[1]
    return weight

def body(arms):
    # Hooded top: torso, hood and sleeves fused and smoothed, then cut to its triangle budget.
    parts = [loft([(.77, .150, .105, 0, 0), (.80, .172, .126, 0, 0), (.86, .176, .128, 0, 0), (1.00, .164, .118, 0, 0), (1.16, .178, .122, 0, -.004), (1.28, .188, .114, 0, 0), (1.345, .150, .092, 0, .006), (1.39, .085, .072, 0, .008), (1.415, .066, .062, 0, .006)], 24),
             ball((0, .075, 1.365), (.112, .062, .075), 16, 10)]
    for shoulder, elbow, wrist, _, _ in arms:
        s, e, w = map(Vector, (shoulder, elbow, wrist))
        parts.append(tube([((s.x * .5, s.y, s.z - .01), .078), (s, .072), (s.lerp(e, .35), .064), (s.lerp(e, .93), .053), (e.lerp(w, .07), .052), (e.lerp(w, .85), .042), (w, .043)], 14))
    top = join(parts)
    modify(top, "REMESH", mode="VOXEL", voxel_size=.012)
    modify(top, "SMOOTH", factor=.5, iterations=6)
    modify(top, "TRIANGULATE")
    modify(top, "DECIMATE", ratio=360 / len(top.data.polygons))
    parts = [paint(top, (1, 1, 1), follow_arms(arms))]
    for side in (-1, 1):
        parts.append(paint(loft([(.055, .056, .064, side * .100, .004), (.28, .062, .070, side * .096, .012), (.46, .066, .074, side * .093, -.006), (.64, .082, .092, side * .089, -.002), (.82, .090, .108, side * .083, 0)], 7), TROUSERS))
        shoe = ball((side * .104, -.045, .040), (.050, .128, .052), 6, 4)
        for v in shoe.data.vertices: v.co.z = max(v.co.z, 0)
        parts.append(paint(shoe, (.95, .95, .95)))
    return join(parts)

TROUSERS = (.42, .46, .62)  # crowd.js paints the 10-20 m box figures with the same colour

def hands(arms):
    return join([paint(ball(fist, (.036, .042, .048) if amount else (.020, .034, .062), 6, 4), (1, 1, 1), amount) for *_, fist, amount in arms])

# Heads --------------------------------------------------------------------------------------------------------------
def patch(tree, outline, rgb, lift=.003):  # thin fan laid just in front of the face, following its curve
    middle = tuple(sum(c) / len(outline) for c in zip(*outline))
    bm = bmesh.new()
    centre, *rim = [bm.verts.new((x, tree.ray_cast(Vector((x, -1, z)), Vector((0, 1, 0)))[0].y - lift, z)) for x, z in [middle, *outline]]
    for a, b in zip(rim, rim[1:] + rim[:1]): bm.faces.new((centre, a, b))
    o = obj(bm)
    if o.data.polygons[0].normal.y > 0: o.data.flip_normals()
    return paint(o, rgb)

def oval(x, z, w, h, n=6):
    return [(x + w * math.cos(2 * math.pi * i / n), z + h * math.sin(2 * math.pi * i / n)) for i in range(n)]

def smile(w, h, lift):  # a closed mouth, corners up
    xs = [-1, -.5, 0, .5, 1]
    z = lambda x: 1.4775 + lift * x * x
    return [(x * w, z(x) - h * (1 - x * x)) for x in xs] + [(x * w, z(x) + h * .4 * (1 - x * x)) for x in xs[-2:0:-1]]

def head(hair, rgb, singing):
    face = loft([(1.432, .022, .024, 0, -.070), (1.446, .042, .046, 0, -.055), (1.480, .061, .074, 0, -.030), (1.520, .069, .088, 0, -.014), (1.560, .073, .094, 0, -.008), (1.605, .070, .090, 0, -.002), (1.645, .045, .058, 0, .004)], 10)
    tree = BVHTree.FromObject(face, bpy.context.evaluated_depsgraph_get())
    parts = [paint(o, (1, 1, 1)) for o in (face, loft([(1.35, .056, .056, 0, .004), (1.48, .050, .052, 0, 0)], 6), ball((0, -.103, 1.522), (.010, .015, .020), 5, 3))]
    for side in (-1, 1):
        parts.append(patch(tree, oval(side * .029, 1.548, .0125, .0065), (.05, .045, .045)))
        parts.append(patch(tree, oval(side * .029, 1.571, .0185, .0042), (.12, .09, .08)))
    if singing:
        parts.append(patch(tree, oval(0, 1.4765, .0215, .0165, 8), (.62, .30, .30)))
        parts.append(patch(tree, oval(0, 1.4765, .0155, .0105, 8), (.10, .03, .035), .0045))
    else:
        parts.append(patch(tree, smile(.024, .0062, .006), (.50, .22, .22)))
    return join(parts + [paint(o, rgb) for o in hair()])

# The hair is a closed shape that dips inside the head where the face is, so it never shows an open edge.
def scalp(fringe, side_length, width=1.0, n=(12, 8)):
    o = ball((0, .012, 1.565), (.092 * width, .114, .108), *n)
    for v in o.data.vertices:
        c = v.co
        if c.y < -.030 and c.z < fringe(c.x): c.x *= .62; c.y = -.02
        elif c.z < 1.50: c.z = max(c.z - side_length, 1.50 - side_length * 2.2)
    return o

def short(): return [scalp(lambda x: 1.600, .025)]
def swept():  # longer on top, pushed up and to one side
    o = scalp(lambda x: 1.600, .010, .97)
    for v in o.data.vertices:
        if v.co.z > 1.60: v.co.z += (v.co.z - 1.60) * (.35 + 3.5 * max(0, .03 - v.co.y) + 2 * v.co.x)
    return [o]
def bob(): return [scalp(lambda x: 1.560, .050, 1.10)]
def long():  # centre parting, falls down the back over the hood
    back = loft([(1.14, .045, .010, 0, .150), (1.19, .085, .024, 0, .150), (1.30, .100, .034, 0, .138), (1.41, .100, .050, 0, .095), (1.51, .088, .074, 0, .040), (1.57, .060, .060, 0, .040)], 8)
    return [scalp(lambda x: 1.615, .045, 1.04), back]
def ponytail():
    tail = tube([((0, .105, 1.615), .018), ((0, .165, 1.620), .034), ((0, .200, 1.540), .036), ((0, .195, 1.420), .026), ((0, .180, 1.340), .008)], 6)
    return [scalp(lambda x: 1.615, .006), tail]

parts = {f"body{i}": body(arms) for i, arms in enumerate(POSES)}
parts |= {f"hands{i}": hands(arms) for i, arms in enumerate(POSES)}
styles = [(short, (.085, .060, .050), False), (swept, (.16, .095, .060), True), (bob, (.070, .055, .055), True), (long, (.20, .115, .070), False), (ponytail, (.065, .050, .045), True)]
parts |= {f"head{i}": head(*style) for i, style in enumerate(styles)}

# Ambient occlusion in the vertex colours: folds, armpits and the neck stay dark at no cost per frame. ----------------
graph = bpy.context.evaluated_depsgraph_get()
trees = {name: BVHTree.FromObject(o, graph) for name, o in parts.items()}
RAYS = [Vector((math.cos(i * 2.399963) * math.sqrt(1 - z * z), math.sin(i * 2.399963) * math.sqrt(1 - z * z), z)) for i in range(64) for z in [(i + .5) / 64]]
out = {}
for name, o in parts.items():
    pose = name[-1] if name[0] == "b" or name[:2] == "ha" else "0"
    near = [trees[name]] + [trees[n] for n in (f"body{pose}", f"hands{pose}", "head0") if n != name and not (name[:4] == "head" and n == "head0")]
    select([o]); bpy.ops.object.shade_smooth()
    layer = o.data.color_attributes["Color"]; colours = []
    for i, v in enumerate(o.data.vertices):
        turn = Vector((0, 0, 1)).rotation_difference(v.normal); origin = v.co + v.normal * .006; open_sky = 0
        for ray in RAYS:
            d = turn @ ray
            blocked = d.z < 0 and -origin.z / d.z < .6 or any(t.ray_cast(origin, d, .6)[0] for t in near)
            if not blocked: open_sky += ray.z
        shade = .35 + .65 * open_sky / sum(r.z for r in RAYS)
        r, g, b, follow = layer.data[i].color
        colours += [round(r * shade, 3), round(g * shade, 3), round(b * shade, 3), round(follow, 2)]
    o.data.calc_loop_triangles()
    flat = lambda vectors, digits: [round(c, digits) for v in vectors for c in (v.x, v.z, -v.y)]  # to three.js axes
    attribute = lambda size, array: {"itemSize": size, "type": "Float32Array", "array": array}
    out[name] = {"data": {  # the format THREE.BufferGeometryLoader reads
        "attributes": {"position": attribute(3, flat([v.co for v in o.data.vertices], 4)), "normal": attribute(3, flat([v.normal for v in o.data.vertices], 2)), "color": attribute(4, colours)},
        "index": {"type": "Uint16Array", "array": [i for t in o.data.loop_triangles for i in t.vertices]}}}
    print(name, len(o.data.loop_triangles), "triangles")
with open(OUT, "w", newline="\n") as f: json.dump(out, f, separators=(",", ":"))
