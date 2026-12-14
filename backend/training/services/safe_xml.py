"""Bound XML parsing before building a tree from an uploaded file."""
from xml.etree import ElementTree
from xml.parsers import expat


def parse_untrusted_xml(data, max_elements, error, kind, too_many=None):
    scan = expat.ParserCreate()
    elements = 0

    def refuse(*args):
        raise error(f'That file declares a document type, which {kind} files don’t use.')

    def count(*args):
        nonlocal elements
        elements += 1
        if elements > max_elements:
            raise error(too_many or f'That {kind} file has too many XML elements.')

    scan.StartDoctypeDeclHandler = refuse
    scan.EntityDeclHandler = refuse
    scan.StartElementHandler = count
    try:
        scan.Parse(data, True)
        return ElementTree.fromstring(data)
    except error:
        raise
    except (expat.ExpatError, ElementTree.ParseError, LookupError, ValueError) as exc:
        raise error(f'That file isn’t a readable {kind} file.') from exc
