import javax.xml.transform.stream.*; import javax.xml.XMLConstants; import javax.xml.validation.*; import java.io.*; import java.nio.file.*; import java.util.*; import java.util.stream.*; import net.sf.saxon.s9api.*;
/** Runs the official rules. java -cp saxon.jar:xmlresolver.jar Oracle.java RULES_FOLDER XML_FOLDER > oracle.tsv
    A line for each file: name, ids of failed rules (or !ERROR), result of the UBL 2.1 schema. Folder layout: see README. */
public class Oracle {
  public static void main(String[] a) throws Exception {
    File r = new File(a[0]); Processor p = new Processor(false); XsltCompiler c = p.newXsltCompiler();
    XsltExecutable[] x = { c.compile(new StreamSource(new File(r, "ennew/eInvoicing-EN16931-validation-1.3.17/ubl/xslt/EN16931-UBL-validation.xslt"))),
      c.compile(new StreamSource(new File(r, "peppol/external/schematron/openpeppol/2026.11/xslt/PEPPOL-EN16931-UBL.xslt"))) };
    SchemaFactory f = SchemaFactory.newInstance(XMLConstants.W3C_XML_SCHEMA_NS_URI); Map<String, Schema> s = new HashMap<>();
    for (String t : new String[]{"Invoice", "CreditNote"}) s.put(t, f.newSchema(new File(r, "oasis/xsd/maindoc/UBL-" + t + "-2.1.xsd")));
    XPathCompiler xp = p.newXPathCompiler(); xp.declareNamespace("s", "http://purl.oclc.org/dsdl/svrl");
    List<Path> files; try (Stream<Path> w = Files.walk(Path.of(a[1]))) { files = w.filter(q -> q.toString().endsWith(".xml")).sorted().toList(); }
    PrintStream out = new PrintStream(System.out, true, "UTF-8");
    for (Path q : files) {
      StringBuilder line = new StringBuilder(q.getFileName().toString());
      for (XsltExecutable e : x) {
        String ids;
        try {
          XdmDestination d = new XdmDestination(); Xslt30Transformer t = e.load30(); t.setErrorListener(new javax.xml.transform.ErrorListener() { public void warning(javax.xml.transform.TransformerException z) {} public void error(javax.xml.transform.TransformerException z) {} public void fatalError(javax.xml.transform.TransformerException z) {} });
          t.transform(new StreamSource(q.toFile()), d); TreeSet<String> set = new TreeSet<>();
          for (XdmItem it : xp.evaluate("//s:failed-assert|//s:successful-report", d.getXdmNode())) set.add(((XdmNode) it).getAttributeValue(new QName("id")));
          ids = String.join(",", set);
        } catch (Exception z) { ids = "!ERROR"; }
        line.append('\t').append(ids);
      }
      String xsd = "ok"; try { String text = Files.readString(q); s.get(text.contains("CreditNote-2\"") ? "CreditNote" : "Invoice").newValidator().validate(new StreamSource(q.toFile())); } catch (Exception z) { xsd = "bad"; }
      out.println(line.append('\t').append(xsd));
    }
  }
}
